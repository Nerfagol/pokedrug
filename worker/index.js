import { ApiError, invalidRequest, unavailable } from "./errors.js";
import { createSession, deleteExpiredSessions, fetchLeaderboard, requireDatabase, submitScore } from "./storage.js";
import { readJson, validateQuery, validateScoreRequest, validateSessionRequest } from "./validation.js";
import { challengeDataFor, getSessionSiteKey, verifyNewScore } from "./turnstile.js";

const ROUTES = new Map([
  ["/leaderboard", { method: "GET", limiter: "READ_LIMITER" }],
  ["/sessions", { method: "POST", limiter: "SESSION_LIMITER" }],
  ["/scores", { method: "POST", limiter: "SCORE_LIMITER" }],
]);

function allowedOrigins(env) {
  if (typeof env.ALLOWED_ORIGINS !== "string") throw unavailable();
  const origins = env.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean);
  if (!origins.length || origins.some((origin) => {
    try {
      const url = new URL(origin);
      return !["http:", "https:"].includes(url.protocol) || url.origin !== origin;
    } catch {
      return true;
    }
  })) throw unavailable();
  return new Set(origins);
}

function responseHeaders(origin, extra = {}) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin",
    ...extra,
  });
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function jsonResponse(body, status, origin, headers) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin, headers) });
}

function methodError(route) {
  return new ApiError(405, "method_not_allowed", "Method not allowed.", { Allow: `${route.method}, OPTIONS` });
}

async function enforceRateLimit(request, env, binding) {
  const limiter = env[binding];
  if (typeof limiter?.limit !== "function") throw unavailable();
  // Cloudflare replaces this header at its edge. Never trust forwarding headers
  // supplied by clients, and never store or log the transient rate-limit key.
  const key = request.headers.get("CF-Connecting-IP") || "missing-client-ip";
  const result = await limiter.limit({ key });
  if (result?.success === false) {
    throw new ApiError(429, "rate_limited", "Too many requests. Try again later.", { "Retry-After": "60" });
  }
  if (result?.success !== true) throw unavailable();
}

async function handleFetch(request, env) {
  let corsOrigin;
  try {
    const origins = allowedOrigins(env);
    const origin = request.headers.get("Origin");
    if (origin && origins.has(origin)) corsOrigin = origin;
    if (origin && !corsOrigin) throw new ApiError(403, "forbidden", "Origin not allowed.");

    const url = new URL(request.url);
    const route = ROUTES.get(url.pathname);
    if (!route) throw new ApiError(404, "not_found", "Endpoint not found.");
    const limit = validateQuery(url, url.pathname);
    if ((route.method === "POST" || request.method === "OPTIONS") && !corsOrigin) {
      throw new ApiError(403, "forbidden", "An allowed Origin is required.");
    }
    if (request.method === "OPTIONS") {
      if (request.headers.get("Access-Control-Request-Method") !== route.method) throw methodError(route);
      const requestedHeaders = (request.headers.get("Access-Control-Request-Headers") || "")
        .split(",").map((header) => header.trim().toLowerCase()).filter(Boolean);
      if (requestedHeaders.some((header) => header !== "content-type")) throw invalidRequest();
      return new Response(null, { status: 204, headers: responseHeaders(corsOrigin, {
        "Access-Control-Allow-Methods": route.method,
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      }) });
    }
    if (request.method !== route.method) throw methodError(route);
    await enforceRateLimit(request, env, route.limiter);

    if (url.pathname === "/leaderboard") {
      const data = await fetchLeaderboard(requireDatabase(env), limit);
      return jsonResponse({ data }, 200, corsOrigin);
    }
    const body = await readJson(request);
    if (url.pathname === "/sessions") {
      validateSessionRequest(body);
      const siteKey = getSessionSiteKey(env);
      const data = await createSession(requireDatabase(env));
      if (siteKey) {
        data.turnstile_site_key = siteKey;
        data.turnstile_challenge_data = await challengeDataFor(data.session_id);
      }
      return jsonResponse({ data }, 201, corsOrigin);
    }
    const payload = validateScoreRequest(body);
    const { data, status } = await submitScore(requireDatabase(env), payload, () => verifyNewScore(env, {
      token: body.turnstile_token,
      origin: corsOrigin,
      sessionId: payload.session_id,
    }));
    return jsonResponse({ data }, status, corsOrigin);
  } catch (error) {
    const failure = error instanceof ApiError ? error : unavailable();
    return jsonResponse({ error: { code: failure.code, message: failure.message } }, failure.status, corsOrigin, failure.headers);
  }
}

export default {
  fetch: handleFetch,
  async scheduled(controller, env, ctx) {
    const cleanup = deleteExpiredSessions(env);
    ctx.waitUntil(cleanup);
    await cleanup;
  },
};
