import test from "node:test";
import assert from "node:assert/strict";
import { createEnvironment } from "./helpers/database.js";
import { seedSession } from "./helpers/fixtures.js";

test("migrations create private sessions, public results and indexes for bounded routine reads", (t) => {
  const { sqlite } = createEnvironment(t);
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name);
  assert.ok(tables.includes("sessions"), "sessions schema is missing");
  assert.ok(tables.includes("leaderboard_entries"), "leaderboard schema is missing");
  const sessionPlan = sqlite.prepare("EXPLAIN QUERY PLAN DELETE FROM sessions WHERE expires_at <= ?").all("2026-12-12T00:00:00.000Z");
  assert.ok(sessionPlan.some(({ detail }) => /USING.*INDEX/.test(detail)), "expiration lookup should use an index");
  const leaderboardPlan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak, created_at FROM leaderboard_entries ORDER BY score DESC, answered DESC, accuracy DESC, created_at ASC LIMIT 10").all();
  assert.ok(leaderboardPlan.some(({ detail }) => /USING.*INDEX/.test(detail)), "leaderboard order should use an index");
  assert.ok(leaderboardPlan.every(({ detail }) => !detail.includes("TEMP B-TREE")), "leaderboard should not sort the full history");
});

test("database rejects duplicate session results and out-of-range metrics independently of the Worker", (t) => {
  const { sqlite } = createEnvironment(t);
  const sessionId = seedSession(sqlite);
  const insert = sqlite.prepare(`INSERT INTO leaderboard_entries
    (session_id, submission_hash, nickname, score, answered, accuracy, acc_drug, acc_pokemon, max_streak, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const row = [sessionId, "a".repeat(64), "Test", 12, 20, 0.6, 75, 75, 4, "2026-12-12T00:00:00.000Z"];
  insert.run(...row);
  assert.throws(() => insert.run(...row), /UNIQUE/);
  for (const [index, value] of [[2, ""], [2, "a".repeat(21)], [3, -1], [3, 21], [4, 19], [4, 101], [5, 1.1], [5, 0.9], [6, 101], [7, -1], [8, 13], [3, 1.5]]) {
    const invalid = [...row];
    invalid[0] = seedSession(sqlite);
    invalid[index] = value;
    assert.throws(() => insert.run(...invalid), /CHECK|cannot store REAL/);
  }
});
