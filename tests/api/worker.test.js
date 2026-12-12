import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import worker from "../../worker/index.js";
import { createEnvironment, createLimiter } from "./helpers/database.js";
import { canonicalIds, fixtureDeck, jsonStream, makeRequest, seedSession, submission } from "./helpers/fixtures.js";

const PUBLIC_FIELDS = ["nickname", "score", "answered", "accuracy", "acc_drug", "acc_pokemon", "max_streak", "created_at"];

async function assertFailure(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("Content-Type"), /^application\/json/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.deepEqual(Object.keys(body.error).sort(), ["code", "message"]);
  assert.equal(body.error.code, code);
  assert.equal(typeof body.error.message, "string");
  return body;
}

test("issues a random two-hour session with 100 unique canonical questions and a private truth snapshot", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const before = Date.now();
  const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), env);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data).sort(), ["expires_at", "question_ids", "session_id"]);
  assert.match(data.session_id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  assert.equal(new Set(data.question_ids).size, 100);
  assert.deepEqual([...data.question_ids].sort(), [...canonicalIds].sort());
  assert.ok(Date.parse(data.expires_at) >= before + 7_200_000);
  assert.ok(Date.parse(data.expires_at) <= Date.now() + 7_200_000);
  const row = sqlite.prepare("SELECT * FROM sessions WHERE id = ?").get(data.session_id);
  const savedDeck = JSON.parse(row.deck_json);
  assert.deepEqual(savedDeck.map(({ question_id }) => question_id), data.question_ids);
  assert.ok(savedDeck.every(({ question_id, type }) => question_id.startsWith(`${type}:`)));
  assert.equal(row.expires_at, data.expires_at);
  const next = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), env);
  const another = (await next.json()).data;
  assert.notEqual(another.session_id, data.session_id);
  assert.notDeepEqual(another.question_ids, data.question_ids);
});

test("scores the ordered deck on the server, counting skips only in overall accuracy", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const sessionId = seedSession(sqlite);
  const choices = [
    "pokemon", "pokemon", "drug", "skip", "pokemon", "pokemon", "pokemon", "drug", "skip", "pokemon",
    "drug", "drug", "drug", "pokemon", "skip", "drug", "drug", "skip", "pokemon", "drug",
  ];
  const response = await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(sessionId, { choices }) }), env);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data).sort(), [...PUBLIC_FIELDS].sort());
  assert.deepEqual({ ...data, created_at: undefined }, {
    nickname: "Игрок_1", score: 12, answered: 20, accuracy: 0.6,
    acc_drug: 75, acc_pokemon: 75, max_streak: 4, created_at: undefined,
  });
  assert.ok(Number.isFinite(Date.parse(data.created_at)));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count, 1);
});

test("rounds category percentages and returns null when that category contains only skips", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const choices = ["pokemon", "pokemon", "drug", ...Array(17).fill("skip")];
  const response = await worker.fetch(makeRequest("/scores", {
    method: "POST", body: submission(seedSession(sqlite), { choices }),
  }), env);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.score, 2);
  assert.equal(data.accuracy, 0.1);
  assert.equal(data.acc_pokemon, 67);
  assert.equal(data.acc_drug, null);
  assert.equal(data.max_streak, 2);
});

test("accepts all skips and a full 100-question answer prefix", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const skipped = await worker.fetch(makeRequest("/scores", {
    method: "POST", body: submission(seedSession(sqlite), { choices: Array(20).fill("skip") }),
  }), env);
  const zero = (await skipped.json()).data;
  assert.equal(skipped.status, 201);
  assert.equal(zero.score, 0);
  assert.equal(zero.accuracy, 0);
  assert.equal(zero.acc_pokemon, null);
  assert.equal(zero.acc_drug, null);
  assert.equal(zero.max_streak, 0);
  const complete = await worker.fetch(makeRequest("/scores", {
    method: "POST", body: submission(seedSession(sqlite), { count: 100 }),
  }), env);
  const perfect = (await complete.json()).data;
  assert.equal(complete.status, 201);
  assert.equal(perfect.score, 100);
  assert.equal(perfect.answered, 100);
  assert.equal(perfect.accuracy, 1);
  assert.equal(perfect.acc_pokemon, 100);
  assert.equal(perfect.acc_drug, 100);
  assert.equal(perfect.max_streak, 100);
});

test("uses the saved truth snapshot rather than deriving score from client-visible IDs", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const deck = fixtureDeck.map((item) => ({ ...item }));
  deck[0].type = "drug";
  const response = await worker.fetch(makeRequest("/scores", {
    method: "POST", body: submission(seedSession(sqlite, { deck })),
  }), env);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.score, 19);
  assert.equal(data.max_streak, 19);
});

test("identical concurrent retries store one row and return the same immutable result", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const body = submission(seedSession(sqlite), { nickname: "  E\u0301quipe_1  " });
  const responses = await Promise.all(Array.from({ length: 6 }, () => worker.fetch(makeRequest("/scores", { method: "POST", body }), env)));
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 200, 200, 200, 200, 201]);
  const results = await Promise.all(responses.map((response) => response.json()));
  assert.ok(results.every((result) => JSON.stringify(result) === JSON.stringify(results[0])));
  assert.equal(results[0].data.nickname, "Équipe_1");
  const normalizedRetry = {
    answers: body.answers.map(({ question_id, choice }) => ({ choice, question_id })),
    nickname: "Équipe_1",
    session_id: body.session_id.toUpperCase(),
  };
  const retry = await worker.fetch(makeRequest("/scores", { method: "POST", body: normalizedRetry }), env);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), results[0]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count, 1);
});

test("conflicting concurrent submissions cannot replace the winning row", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const id = seedSession(sqlite);
  const responses = await Promise.all(["First", "Second"].map((nickname) => worker.fetch(makeRequest("/scores", {
    method: "POST", body: submission(id, { nickname }),
  }), env)));
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  const winner = (await responses.find(({ status }) => status === 201).json()).data;
  await assertFailure(responses.find(({ status }) => status === 409), 409, "conflict");
  const altered = submission(id, { nickname: winner.nickname });
  altered.answers[0].choice = "skip";
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body: altered }), env), 409, "conflict");
  const row = sqlite.prepare("SELECT nickname, score FROM leaderboard_entries WHERE session_id = ?").get(id);
  assert.equal(row.nickname, winner.nickname);
  assert.equal(row.score, 20);
});

test("rejects unknown and expired sessions, including expired retries", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(randomUUID()) }), env), 404, "session_not_found");
  const expired = seedSession(sqlite, { expiresAt: Date.now() - 1000 });
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(expired) }), env), 410, "session_expired");
  const id = seedSession(sqlite);
  assert.equal((await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(id) }), env)).status, 201);
  sqlite.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(id) }), env), 410, "session_expired");
});

test("rejects forged aggregate fields, malformed shapes, and invalid answer counts before reading D1", async (t) => {
  const { env } = createEnvironment(t, { DB: { prepare() { throw new Error("unexpected database access"); } } });
  const valid = submission(randomUUID());
  const payloads = [
    null, [], "object", {}, { ...valid, score: 100 }, { ...valid, accuracy: 1 }, { ...valid, user_agent: "x" },
    { ...valid, session_id: "not-a-session" }, { ...valid, answers: valid.answers.slice(0, 19) },
    { ...valid, answers: Array(101).fill(valid.answers[0]) }, { ...valid, answers: {} },
    { ...valid, answers: [null, ...valid.answers.slice(1)] },
    { ...valid, answers: [{ ...valid.answers[0], truth: "pokemon" }, ...valid.answers.slice(1)] },
    { ...valid, answers: [{ question_id: valid.answers[0].question_id, choice: "correct" }, ...valid.answers.slice(1)] },
    { ...valid, answers: [{ question_id: 3, choice: "drug" }, ...valid.answers.slice(1)] },
  ];
  for (const body of payloads) {
    await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body }), env), 400, "invalid_request");
  }
});

test("rejects reordered, duplicate, unknown and noncontiguous question IDs without insertion", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const id = seedSession(sqlite);
  const payloads = Array.from({ length: 4 }, () => submission(id));
  [payloads[0].answers[0], payloads[0].answers[1]] = [payloads[0].answers[1], payloads[0].answers[0]];
  payloads[1].answers[1] = payloads[1].answers[0];
  payloads[2].answers[0].question_id = "drug:99999";
  payloads[3].answers[19].question_id = fixtureDeck[20].question_id;
  for (const body of payloads) {
    await assertFailure(await worker.fetch(makeRequest("/scores", { method: "POST", body }), env), 400, "invalid_request");
  }
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count, 0);
});

test("validates nicknames by Unicode code point, rejecting HTML, SQL and invisible characters", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  for (const nickname of ["", "   ", "A".repeat(21), "🙂", "a b", "<img>", "x');DROP_TABLE", "a\u200bb", "a\nb", 42, null]) {
    await assertFailure(await worker.fetch(makeRequest("/scores", {
      method: "POST", body: submission(seedSession(sqlite), { nickname }),
    }), env), 400, "invalid_request");
  }
  const nickname = "\u{10400}".repeat(20);
  const response = await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(seedSession(sqlite), { nickname }) }), env);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).data.nickname, nickname);
});

test("accepts only an empty object when creating sessions", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  for (const body of [null, [], "", { question_ids: canonicalIds }, { score: 1 }]) {
    await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", body }), env), 400, "invalid_request");
  }
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0);
});

test("requires JSON and bounds actual streamed bytes, even when Content-Length lies", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", body: {}, headers: { "Content-Type": "text/plain" } }), env), 415, "unsupported_media_type");
  const valid = makeRequest("/sessions", {
    method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
    stream: jsonStream(" ".repeat(16_382), "{}"),
  });
  assert.equal((await worker.fetch(valid, env)).status, 201);
  for (const body of [" ".repeat(16_383) + "{}", "é".repeat(9_000)]) {
    const request = makeRequest("/sessions", {
      method: "POST", headers: { "Content-Type": "application/json", "Content-Length": "1" }, stream: jsonStream(body),
    });
    await assertFailure(await worker.fetch(request, env), 413, "payload_too_large");
  }
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
});

test("rejects truncated, malformed and invalid UTF-8 streams without storing sessions", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  for (const stream of [jsonStream('{"nickname":'), jsonStream("{}{}"), jsonStream(""), new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.of(0xff)); controller.close(); } })]) {
    await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, stream }), env), 400, "invalid_request");
  }
  const failedStream = new ReadableStream({ pull(controller) { controller.error(new Error("private stream details")); } });
  const result = await assertFailure(await worker.fetch(makeRequest("/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, stream: failedStream }), env), 400, "invalid_request");
  assert.ok(!JSON.stringify(result).includes("private stream details"));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0);
});

test("requires an explicitly allowed Origin for writes and gives CORS only to allowed origins", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  for (const origin of [null, "null", "https://pokedrug.com.evil.test", "http://localhost:4173", "https://evil.test"]) {
    const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {}, origin }), env);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    await assertFailure(response, 403, "forbidden");
  }
  const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {}, origin: "https://nerfagol.github.io" }), env);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://nerfagol.github.io");
  assert.equal(response.headers.get("Vary"), "Origin");
  assert.equal(response.headers.get("Access-Control-Allow-Credentials"), null);
  assert.equal((await worker.fetch(makeRequest("/leaderboard", { origin: null }), env)).status, 200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
});

test("allows only route-specific preflight methods and Content-Type request headers", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const response = await worker.fetch(makeRequest("/scores", { method: "OPTIONS", headers: {
    "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type",
  } }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://pokedrug.com");
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST");
  assert.equal(response.headers.get("Access-Control-Allow-Headers"), "Content-Type");
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "OPTIONS", headers: { "Access-Control-Request-Method": "DELETE" } }), env), 405, "method_not_allowed");
  await assertFailure(await worker.fetch(makeRequest("/scores", { method: "OPTIONS", headers: { "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization" } }), env), 400, "invalid_request");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count, 0);
});

test("rate limits each route before reading the body or D1, using only Cloudflare's IP header", async (t) => {
  const { env, sqlite } = createEnvironment(t, { SESSION_LIMITER: createLimiter(1) });
  const first = await worker.fetch(makeRequest("/sessions", { method: "POST", body: {} }), env);
  assert.equal(first.status, 201);
  const response = await worker.fetch(makeRequest("/sessions", { method: "POST", body: { forged: true }, headers: { "X-Forwarded-For": "198.51.100.42" } }), env);
  await assertFailure(response, 429, "rate_limited");
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
  const otherIp = makeRequest("/sessions", { method: "POST", body: {}, headers: { "CF-Connecting-IP": "192.0.2.11" } });
  assert.equal((await worker.fetch(otherIp, env)).status, 201);
  for (const [path, binding, method] of [["/leaderboard", "READ_LIMITER", "GET"], ["/scores", "SCORE_LIMITER", "POST"]]) {
    const limited = { ...env, [binding]: createLimiter(0), DB: { prepare() { throw new Error("database must not be read"); } } };
    await assertFailure(await worker.fetch(makeRequest(path, { method, ...(method === "POST" ? { body: {} } : {}) }), limited), 429, "rate_limited");
  }
});

test("missing Cloudflare IPs share one rate bucket regardless of forwarded headers", async (t) => {
  const { env } = createEnvironment(t, { SESSION_LIMITER: createLimiter(1) });
  const requests = ["203.0.113.1", "203.0.113.2"].map((address) => {
    const request = makeRequest("/sessions", { method: "POST", body: {}, headers: { "X-Forwarded-For": address } });
    request.headers.delete("CF-Connecting-IP");
    return request;
  });
  assert.equal((await worker.fetch(requests[0], env)).status, 201);
  await assertFailure(await worker.fetch(requests[1], env), 429, "rate_limited");
});

test("missing or failing limiter, origin and database bindings fail closed without disclosing internals", async (t) => {
  const { env } = createEnvironment(t);
  for (const [path, binding, method] of [["/leaderboard", "READ_LIMITER", "GET"], ["/sessions", "SESSION_LIMITER", "POST"], ["/scores", "SCORE_LIMITER", "POST"]]) {
    const body = method === "POST" ? {} : undefined;
    await assertFailure(await worker.fetch(makeRequest(path, { method, body }), { ...env, [binding]: undefined }), 503, "unavailable");
    const failing = { limit() { throw new Error("secret database host"); } };
    const result = await assertFailure(await worker.fetch(makeRequest(path, { method, body }), { ...env, [binding]: failing }), 503, "unavailable");
    assert.ok(!JSON.stringify(result).includes("secret database host"));
  }
  for (const overrides of [{ DB: undefined }, { ALLOWED_ORIGINS: undefined }, { ALLOWED_ORIGINS: "*" }, { DB: { prepare() { throw new Error("secret SQL connection"); } } }]) {
    const result = await assertFailure(await worker.fetch(makeRequest("/leaderboard"), { ...env, ...overrides }), 503, "unavailable");
    assert.ok(!JSON.stringify(result).includes("secret SQL connection"));
  }
});

test("leaderboard returns only public columns in score, answered, accuracy and age order", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const cases = [
    { nickname: "Low", count: 20, choices: Array(20).fill("skip") },
    { nickname: "HighEarly", count: 20 },
    { nickname: "HighLater", count: 20 },
    { nickname: "MoreAnswers", count: 21, choices: [...Array(20).fill(null), "skip"] },
    { nickname: "Top", count: 100 },
  ];
  for (const [index, entry] of cases.entries()) {
    const id = seedSession(sqlite);
    assert.equal((await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(id, entry) }), env)).status, 201);
    sqlite.prepare("UPDATE leaderboard_entries SET created_at = ? WHERE session_id = ?").run(`2026-12-12T00:00:0${index}.000Z`, id);
  }
  const response = await worker.fetch(makeRequest("/leaderboard?limit=4"), env);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.map(({ nickname }) => nickname), ["Top", "MoreAnswers", "HighEarly", "HighLater"]);
  assert.ok(data.every((row) => JSON.stringify(Object.keys(row).sort()) === JSON.stringify([...PUBLIC_FIELDS].sort())));
  const one = await worker.fetch(makeRequest("/leaderboard?limit=1"), env);
  assert.equal((await one.json()).data.length, 1);
});

test("validates routing and query parameters, disallowing session IDs in URLs", async (t) => {
  const { env } = createEnvironment(t, { DB: { prepare() { throw new Error("database must not be read"); } } });
  for (const path of ["/leaderboard?limit=0", "/leaderboard?limit=11", "/leaderboard?limit=2.5", "/leaderboard?limit=1e1", "/leaderboard?limit=-1", "/leaderboard?limit=", "/leaderboard?limit=2&limit=3", "/leaderboard?session_id=secret", "/leaderboard?other=value"]) {
    await assertFailure(await worker.fetch(makeRequest(path), env), 400, "invalid_request");
  }
  for (const path of ["/sessions?session_id=secret", "/scores?session_id=secret", "/sessions?unexpected=1"]) {
    await assertFailure(await worker.fetch(makeRequest(path, { method: "POST", body: {} }), env), 400, "invalid_request");
  }
  await assertFailure(await worker.fetch(makeRequest("/missing"), env), 404, "not_found");
  const wrongMethod = await worker.fetch(makeRequest("/scores", { method: "GET" }), env);
  assert.equal(wrongMethod.headers.get("Allow"), "POST, OPTIONS");
  await assertFailure(wrongMethod, 405, "method_not_allowed");
});

test("scheduled cleanup deletes expired private decks while preserving leaderboard history", async (t) => {
  const { env, sqlite } = createEnvironment(t);
  const submitted = seedSession(sqlite);
  assert.equal((await worker.fetch(makeRequest("/scores", { method: "POST", body: submission(submitted) }), env)).status, 201);
  sqlite.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), submitted);
  seedSession(sqlite, { expiresAt: Date.now() - 1000 });
  const active = seedSession(sqlite);
  const tasks = [];
  await worker.scheduled({}, env, { waitUntil(task) { tasks.push(task); } });
  await Promise.all(tasks);
  assert.deepEqual(sqlite.prepare("SELECT id FROM sessions").all().map(({ id }) => id), [active]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM leaderboard_entries").get().count, 1);
  const response = await worker.fetch(makeRequest("/leaderboard"), env);
  assert.equal((await response.json()).data.length, 1);
});
