import { ApiError } from "./errors.js";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const VERIFY_TIMEOUT_MS = 4000;
const PROVIDER_FAILURES = new Set(["internal-error", "invalid-input-secret", "missing-input-secret", "bad-request"]);

const verificationUnavailable = () => new ApiError(503, "verification_unavailable", "Verification temporarily unavailable.");
const verificationFailed = () => new ApiError(403, "verification_failed", "Verification failed. Please try again.");

function verificationMode(env) {
  if (env.TURNSTILE_MODE !== "required" && env.TURNSTILE_MODE !== "off") throw verificationUnavailable();
  return env.TURNSTILE_MODE;
}

export function getSessionSiteKey(env) {
  if (verificationMode(env) === "off") return undefined;
  const key = env.TURNSTILE_SITE_KEY;
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]+$/.test(key)) throw verificationUnavailable();
  return key;
}

export async function challengeDataFor(sessionId) {
  // Bind the challenge to the game without including the session bearer in cData.
  const input = new TextEncoder().encode(`pokedrug:turnstile:v1:${sessionId}`);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyNewScore(env, { token, origin, sessionId }) {
  if (verificationMode(env) === "off") return;
  getSessionSiteKey(env);
  const secret = env.TURNSTILE_SECRET_KEY;
  if (typeof secret !== "string" || !secret || /[\s\p{Cc}]/u.test(secret)) throw verificationUnavailable();
  if (token === undefined) throw new ApiError(403, "verification_required", "Verification is required to save a score.");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) throw verificationUnavailable();
    const result = await response.json();
    if (!result || typeof result !== "object" || Array.isArray(result) || typeof result.success !== "boolean") {
      throw verificationUnavailable();
    }
    const errors = result["error-codes"] ?? [];
    if (!Array.isArray(errors) || errors.some((code) => typeof code !== "string" || PROVIDER_FAILURES.has(code))) {
      throw verificationUnavailable();
    }
    if (result.success !== true || result.hostname !== new URL(origin).hostname
      || result.action !== "save_score" || result.cdata !== await challengeDataFor(sessionId)) {
      throw verificationFailed();
    }
  } catch (error) {
    // Provider diagnostics can include request data. Expose only stable public
    // failures, and keep tokens, secrets and client IPs out of storage and logs.
    if (error instanceof ApiError) throw error;
    throw verificationUnavailable();
  } finally {
    clearTimeout(timeout);
  }
}
