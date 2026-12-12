import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import worker from "../../worker/index.js";
import { createEnvironment } from "./helpers/database.js";
import { makeRequest, seedSession, submission } from "./helpers/fixtures.js";

const required = {
  TURNSTILE_MODE: "required",
  TURNSTILE_SITE_KEY: "test-public_site-key",
  TURNSTILE_SECRET_KEY: "test-private-secret",
};
const token = "test-verification-token";
const challengeData = sessionId => createHash("sha256").update(`pokedrug:turnstile:v1:${sessionId}`).digest("hex");
const verified = (sessionId, overrides = {}) => ({
  success: true,
  hostname: "pokedrug.com",
  action: "save_score",
  cdata: challengeData(sessionId),
  ...overrides,
});
const postScore = (env, sessionId, extra = {}) => worker.fetch(makeRequest("/scores", {
  method: "POST", body: { ...submission(sessionId), turnstile_token: token, ...extra },
}), env);
const scoreCount = (sqlite) => sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count;

async function assertFailure(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.deepEqual(Object.keys(body.error).sort(), ["code", "message"]);
  assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, "string");
  assert.ok(!JSON.stringify(body).includes(required.TURNSTILE_SECRET_KEY));
  assert.ok(!JSON.stringify(body).includes(token));
}

test("required sessions expose the validated public key without verifying during start or reads", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Verification must be deferred until score submission."); });
  const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), env);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data).sort(), [
    "expires_at", "question_ids", "session_id", "turnstile_challenge_data", "turnstile_site_key",
  ]);
  assert.equal(data.turnstile_site_key, required.TURNSTILE_SITE_KEY);
  assert.equal(data.turnstile_challenge_data, challengeData(data.session_id));
  assert.equal(data.question_ids.length, 100);
  assert.equal((await worker.fetch(makeRequest("/leaderboard"), env)).status, 200);
  assert.equal(provider.mock.callCount(), 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
});

test("explicit off mode preserves session shape and allows fixture scores without verification", async (t) => {
  const { env, sqlite } = createEnvironment(t, { ...required, TURNSTILE_MODE: "off" });
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Off mode must not call verification."); });
  const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), env);
  assert.equal(response.status, 201);
  assert.deepEqual(Object.keys((await response.json()).data).sort(), ["expires_at", "question_ids", "session_id"]);
  const score = await postScore(env, seedSession(sqlite));
  assert.equal(score.status, 201);
  assert.equal(scoreCount(sqlite), 1);
  assert.equal(provider.mock.callCount(), 0);
});

test("missing or unrecognized deployment mode closes new writes while reads stay available", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Misconfiguration must not call verification."); });
  for (const mode of [undefined, "", "disabled", "OFF", false]) {
    const misconfigured = { ...env, TURNSTILE_MODE: mode };
    await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), misconfigured), 503, "verification_unavailable");
    await assertFailure(await postScore(misconfigured, id), 503, "verification_unavailable");
    assert.equal((await worker.fetch(makeRequest("/leaderboard"), misconfigured)).status, 200);
  }
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
  assert.equal(scoreCount(sqlite), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("required session creation rejects missing and malformed public keys before writing a deck", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("No provider call is needed for session creation."); });
  for (const key of [undefined, "", " ", "key with spaces", "https://example.test/key", "<invalid>", "key\n", 123]) {
    await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), {
      ...env, TURNSTILE_SITE_KEY: key,
    }), 503, "verification_unavailable");
  }
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("required new scores reject missing tokens without contacting the provider or inserting", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("A missing token cannot be verified."); });
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(seedSession(sqlite)) }), env), 403, "verification_required");
  assert.equal(scoreCount(sqlite), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("score token shape stays strict and a request cannot override deployment verification mode", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Malformed input must not reach verification."); });
  for (const invalidToken of [null, false, 0, {}, [], "", " ", " token", "token ", "a\tb", "a\nb", "a\u0000b", "a\u007fb", "a\u0085b", "a\u00a0b", "a".repeat(2049)]) {
    await assertFailure(await postScore(env, id, { turnstile_token: invalidToken }), 400, "invalid_request");
  }
  await assertFailure(await postScore(env, id, { turnstile_mode: "off" }), 400, "invalid_request");
  assert.equal(scoreCount(sqlite), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("required new scores reject missing secret or public-key configuration without calling the provider", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Incomplete configuration must not reach verification."); });
  for (const configuration of [
    { TURNSTILE_SECRET_KEY: undefined }, { TURNSTILE_SECRET_KEY: "" }, { TURNSTILE_SECRET_KEY: " " },
    { TURNSTILE_SECRET_KEY: 123 }, { TURNSTILE_SITE_KEY: undefined }, { TURNSTILE_SITE_KEY: "bad key" },
  ]) {
    await assertFailure(await postScore({ ...env, ...configuration }, id), 503, "verification_unavailable");
  }
  assert.equal(scoreCount(sqlite), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("successful verification sends only secret and response and never stores the token", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  const maxLengthToken = "t".repeat(2048);
  const provider = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
    const parameters = new URLSearchParams(init.body);
    assert.deepEqual([...parameters.keys()].sort(), ["response", "secret"]);
    assert.equal(parameters.get("secret"), required.TURNSTILE_SECRET_KEY);
    assert.equal(parameters.get("response"), maxLengthToken);
    return Response.json(verified(id));
  });
  const response = await postScore(env, id, { turnstile_token: maxLengthToken });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.score, 20);
  assert.deepEqual(Object.keys(data).sort(), ["acc_drug", "acc_pokemon", "accuracy", "answered", "created_at", "max_streak", "nickname", "score"]);
  assert.equal(provider.mock.callCount(), 1);
  const stored = JSON.stringify(sqlite.prepare("SELECT * FROM leaderboard_entries").all());
  assert.ok(!stored.includes(maxLengthToken));
  assert.ok(!stored.includes(required.TURNSTILE_SECRET_KEY));
});

test("saved results replay without tokens, with refreshed tokens, and without any new write or verification", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  const provider = t.mock.method(globalThis, "fetch", async () => Response.json(verified(id)));
  const first = await postScore(env, id);
  assert.equal(first.status, 201);
  const saved = await first.json();
  sqlite.exec("PRAGMA query_only = ON");
  for (const extra of [{ turnstile_token: undefined }, { turnstile_token: "refreshed-token" }, { nickname: "  Игрок_1  ", session_id: id.toUpperCase() }]) {
    const retry = await postScore(env, id, extra);
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), saved);
  }
  // Deployment outages cannot invalidate a saved result while its bearer is live.
  const replay = await postScore({ ...env, TURNSTILE_MODE: undefined, TURNSTILE_SECRET_KEY: undefined }, id, { turnstile_token: undefined });
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), saved);
  await assertFailure(await postScore(env, id, { nickname: "Changed", turnstile_token: undefined }), 409, "conflict");
  assert.equal(provider.mock.callCount(), 1);
  assert.equal(scoreCount(sqlite), 1);
});

test("rejected, duplicate and expired provider tokens cannot create a leaderboard row", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  let reply = { success: false };
  const provider = t.mock.method(globalThis, "fetch", async () => Response.json(reply));
  for (const failure of [
    { success: false }, { success: false, "error-codes": ["invalid-input-response"] },
    { success: false, "error-codes": ["timeout-or-duplicate"] },
  ]) {
    reply = failure;
    await assertFailure(await postScore(env, id), 403, "verification_failed");
  }
  assert.equal(provider.mock.callCount(), 3);
  assert.equal(scoreCount(sqlite), 0);
});

test("verification binds the permitted hostname, save action and hashed session tag before inserting", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  let reply;
  t.mock.method(globalThis, "fetch", async () => Response.json(reply));
  for (const metadata of [
    { hostname: "example.test" }, { hostname: "https://pokedrug.com" }, { hostname: undefined },
    { action: "another_action" }, { action: undefined },
    { cdata: id }, { cdata: undefined }, { cdata: challengeData(randomUUID()) },
  ]) {
    reply = verified(id, metadata);
    await assertFailure(await postScore(env, id), 403, "verification_failed");
  }
  assert.equal(scoreCount(sqlite), 0);
  const githubId = seedSession(sqlite);
  reply = verified(githubId, { hostname: "nerfagol.github.io" });
  const accepted = await worker.fetch(makeRequest("/scores", {
    method: "POST", origin: "https://nerfagol.github.io", body: { ...submission(githubId), turnstile_token: token },
  }), env);
  assert.equal(accepted.status, 201);
});

test("provider network, HTTP, malformed-response and configuration failures are unavailable without insertion", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  let respond;
  t.mock.method(globalThis, "fetch", async () => respond());
  const responses = [
    () => { throw new Error(`Network diagnostic containing ${required.TURNSTILE_SECRET_KEY} and ${token}`); },
    () => new Response("Unavailable", { status: 503 }),
    () => new Response(null, { status: 302, headers: { Location: "https://example.test" } }),
    () => new Response("invalid JSON"),
    () => Response.json(null),
    () => Response.json({ success: "true" }),
    () => Response.json({ success: false, "error-codes": ["internal-error"] }),
    () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }),
    () => Response.json({ success: false, "error-codes": ["missing-input-secret"] }),
    () => Response.json({ success: false, "error-codes": ["bad-request"] }),
  ];
  for (const response of responses) {
    respond = response;
    await assertFailure(await postScore(env, id), 503, "verification_unavailable");
  }
  assert.equal(scoreCount(sqlite), 0);
});

test("verification aborts around four seconds and leaves no leaderboard row", { timeout: 7000 }, async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  let signal;
  t.mock.method(globalThis, "fetch", (url, init) => {
    signal = init.signal;
    return new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  });
  const started = performance.now();
  const response = await postScore(env, seedSession(sqlite));
  await assertFailure(response, 503, "verification_unavailable");
  assert.equal(signal.aborted, true);
  assert.ok(performance.now() - started >= 3500);
  assert.ok(performance.now() - started < 6500);
  assert.equal(scoreCount(sqlite), 0);
});

test("unknown or expired sessions and unordered answers are rejected before verification", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Invalid sessions cannot reach verification."); });
  await assertFailure(await postScore(env, randomUUID()), 404, "session_not_found");
  await assertFailure(await postScore(env, seedSession(sqlite, { expiresAt: Date.now() - 1000 })), 410, "session_expired");
  const id = seedSession(sqlite);
  const answers = submission(id).answers;
  [answers[0], answers[1]] = [answers[1], answers[0]];
  await assertFailure(await postScore(env, id, { answers }), 400, "invalid_request");
  assert.equal(provider.mock.callCount(), 0);
  assert.equal(scoreCount(sqlite), 0);
});

test("expiry during provider verification still prevents the final atomic insertion", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  t.mock.method(globalThis, "fetch", async () => {
    sqlite.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
    return Response.json(verified(id));
  });
  await assertFailure(await postScore(env, id), 410, "session_expired");
  assert.equal(scoreCount(sqlite), 0);
});

test("concurrent successful verifications still create one immutable result for the session", async (t) => {
  const { env, sqlite } = createEnvironment(t, required);
  const id = seedSession(sqlite);
  t.mock.method(globalThis, "fetch", async () => Response.json(verified(id)));
  const responses = await Promise.all([postScore(env, id), postScore(env, id)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
  assert.deepEqual(await responses[0].json(), await responses[1].json());
  assert.equal(scoreCount(sqlite), 1);
});
