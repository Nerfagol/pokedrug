import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../../app/leaderboard.js");

test("unconfigured leaderboard returns an actionable error without a request", async () => {
  const { createLeaderboardClient } = await load();
  const client = createLeaderboardClient({ baseUrl: "", fetchImpl: () => { throw new Error("must not fetch"); } });
  const result = await client.createSession();
  assert.equal(result.data, null);
  assert.equal(result.error.code, "not_configured");
});

test("client reads the public leaderboard and clamps requested row count", async () => {
  const { createLeaderboardClient } = await load();
  let request;
  const row = { nickname: "Tester", score: 20, answered: 20, accuracy: 1, acc_drug: 100, acc_pokemon: null, max_streak: 20, created_at: "2026-12-12T00:00:00Z" };
  const client = createLeaderboardClient({ baseUrl: "https://quiz.example/", fetchImpl: async (url, init) => {
    request = { url, init };
    return Response.json({ data: [row] });
  } });
  const result = await client.fetchTop(100000);
  assert.deepEqual(result.data, [row]);
  assert.equal(request.url, "https://quiz.example/leaderboard?limit=10");
  assert.equal(request.init.credentials, "omit");
});

test("submission uses JSON body without putting bearer session in its URL", async () => {
  const { createLeaderboardClient } = await load();
  let request;
  const payload = { session_id: "12345678-1234-4234-8234-123456789abc", nickname: "Player", answers: [{ question_id: "drug:1", choice: "drug" }] };
  const client = createLeaderboardClient({ baseUrl: "https://quiz.example", fetchImpl: async (url, init) => {
    request = { url, init };
    return Response.json({ data: { score: 1 } }, { status: 201 });
  } });
  assert.equal((await client.insertEntry(payload)).error, null);
  assert.equal(request.url, "https://quiz.example/scores");
  assert.equal(request.init.method, "POST");
  assert.deepEqual(JSON.parse(request.init.body), payload);
  assert.equal(request.init.headers["Content-Type"], "application/json");
});

test("public errors do not echo database internals or arbitrary server messages", async () => {
  const { createLeaderboardClient } = await load();
  const client = createLeaderboardClient({ baseUrl: "https://quiz.example", fetchImpl: async () => Response.json({ error: { code: "unavailable", message: "SQL failed with private token secret123" } }, { status: 503 }) });
  const result = await client.fetchTop();
  assert.equal(result.error.code, "unavailable");
  assert.doesNotMatch(result.error.message, /SQL|secret123/);
});

test("malformed success response and network failure become handled errors", async () => {
  const { createLeaderboardClient } = await load();
  const malformed = createLeaderboardClient({ baseUrl: "https://quiz.example", fetchImpl: async () => new Response("<html>proxy error</html>") });
  assert.equal((await malformed.fetchTop()).data, null);
  const offline = createLeaderboardClient({ baseUrl: "https://quiz.example", fetchImpl: async () => { throw new TypeError("Network failed"); } });
  assert.equal((await offline.createSession()).error.code, "unavailable");
});

test("client refuses insecure remote URLs and credentials in API configuration", async () => {
  const { createLeaderboardClient } = await load();
  for (const baseUrl of ["http://quiz.example", "https://user:password@quiz.example", "javascript:alert(1)", "https://quiz.example?token=abc"]) {
    const client = createLeaderboardClient({ baseUrl, fetchImpl: () => { throw new Error("must not fetch"); } });
    assert.equal((await client.fetchTop()).error.code, "not_configured");
  }
});

test("rate limiting and expired sessions have specific recovery messages", async () => {
  const { createLeaderboardClient } = await load();
  for (const [code, status] of [["rate_limited", 429], ["session_expired", 410]]) {
    const client = createLeaderboardClient({ baseUrl: "https://quiz.example", fetchImpl: async () => Response.json({ error: { code } }, { status }) });
    const result = await client.insertEntry({});
    assert.equal(result.error.code, code);
    assert.ok(result.error.message.length > 10);
  }
});
