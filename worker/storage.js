import { ApiError, unavailable } from "./errors.js";
import { createDeck } from "./questions.js";
import { scoreAnswers } from "./scoring.js";

const PUBLIC_COLUMNS = "nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak, created_at";
const SESSION_LIFETIME_MS = 2 * 60 * 60 * 1000;

export function requireDatabase(env) {
  if (typeof env.DB?.prepare !== "function") throw unavailable();
  return env.DB;
}

export async function createSession(db) {
  const now = Date.now();
  const sessionId = crypto.randomUUID();
  const deck = createDeck();
  const expiresAt = new Date(now + SESSION_LIFETIME_MS).toISOString();
  const result = await db.prepare("INSERT INTO sessions (id, deck_json, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(sessionId, JSON.stringify(deck), new Date(now).toISOString(), expiresAt).run();
  if (!result.success) throw unavailable();
  return { session_id: sessionId, question_ids: deck.map(({ question_id }) => question_id), expires_at: expiresAt };
}

export async function fetchLeaderboard(db, limit) {
  const result = await db.prepare(`SELECT ${PUBLIC_COLUMNS} FROM leaderboard_entries
    ORDER BY score DESC, answered DESC, accuracy DESC, created_at ASC LIMIT ?`).bind(limit).all();
  if (!result.success) throw unavailable();
  return result.results;
}

async function submissionHash(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function findLiveResult(db, sessionId) {
  return db.prepare(`SELECT submission_hash, ${PUBLIC_COLUMNS} FROM leaderboard_entries
    WHERE session_id = ? AND EXISTS (
      SELECT 1 FROM sessions WHERE id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    )`).bind(sessionId, sessionId).first();
}

function scoreResponse(saved, digest, status) {
  if (saved.submission_hash !== digest) throw new ApiError(409, "conflict", "Session already has a different result.");
  const { submission_hash: ignoredHash, ...data } = saved;
  return { data, status };
}

export async function submitScore(db, payload, verifyNewScore) {
  const session = await db.prepare("SELECT deck_json, expires_at FROM sessions WHERE id = ?").bind(payload.session_id).first();
  if (!session) throw new ApiError(404, "session_not_found", "Session not found.");
  if (session.expires_at <= new Date().toISOString()) throw new ApiError(410, "session_expired", "Session expired.");
  const metrics = scoreAnswers(JSON.parse(session.deck_json), payload.answers);
  const digest = await submissionHash(payload);
  // Returning a previously authorized result needs no new provider token or
  // write. The original session bearer and immutable digest still have to match.
  const existing = await findLiveResult(db, payload.session_id);
  if (existing) return scoreResponse(existing, digest, 200);
  await verifyNewScore();
  const createdAt = new Date().toISOString();

  // The unique constraint settles concurrent retries. The INSERT also checks
  // expiry using the database clock, closing the gap after loading the deck.
  const inserted = await db.prepare(`INSERT INTO leaderboard_entries
    (session_id, submission_hash, nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM sessions
    WHERE id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    ON CONFLICT (session_id) DO NOTHING`)
    .bind(payload.session_id, digest, payload.nickname, metrics.score, metrics.answered, metrics.accuracy,
      metrics.acc_drug, metrics.acc_pokemon, metrics.max_streak, createdAt, payload.session_id).run();
  if (!inserted.success) throw unavailable();

  const saved = await findLiveResult(db, payload.session_id);
  if (!saved) throw new ApiError(410, "session_expired", "Session expired.");
  return scoreResponse(saved, digest, inserted.meta.changes === 1 ? 201 : 200);
}

export async function deleteExpiredSessions(env) {
  try {
    const result = await requireDatabase(env).prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .bind(new Date().toISOString()).run();
    if (!result.success) throw unavailable();
  } catch {
    // Scheduled failures remain visible to the platform without carrying SQL,
    // request payloads, or capability values into application logs.
    throw new Error("Session cleanup failed.");
  }
}
