import { ApiError, invalidRequest } from "./errors.js";

const MAX_BODY_BYTES = 16 * 1024;
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const QUESTION_ID = /^(?:pokemon:[a-z0-9-]{1,80}|drug:[1-9][0-9]{0,9})$/;

export function hasExactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

export async function readJson(request) {
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new ApiError(415, "unsupported_media_type", "Content-Type must be application/json.");
  }
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "Request body is too large.");
  }
  if (!request.body) throw invalidRequest();

  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, "payload_too_large", "Request body is too large.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalidRequest();
  } finally {
    reader.releaseLock();
  }
}

export function validateSessionRequest(value) {
  if (!hasExactKeys(value, [])) throw invalidRequest();
}

export function validateScoreRequest(value) {
  if (!hasExactKeys(value, ["session_id", "nickname", "answers"])
    && !hasExactKeys(value, ["session_id", "nickname", "answers", "turnstile_token"])) throw invalidRequest();
  if (Object.hasOwn(value, "turnstile_token") && (typeof value.turnstile_token !== "string"
    || !value.turnstile_token.length || value.turnstile_token.length > 2048
    || /[\s\p{Cc}]/u.test(value.turnstile_token))) throw invalidRequest();
  if (typeof value.session_id !== "string" || !UUID.test(value.session_id)) throw invalidRequest();
  if (typeof value.nickname !== "string") throw invalidRequest();
  const nickname = value.nickname.trim().normalize("NFC");
  const length = Array.from(nickname).length;
  if (length < 1 || length > 20 || !/^[\p{L}\p{N}_-]+$/u.test(nickname)) throw invalidRequest();
  if (!Array.isArray(value.answers) || value.answers.length < 20 || value.answers.length > 100) throw invalidRequest();

  const answers = value.answers.map((answer) => {
    if (!hasExactKeys(answer, ["question_id", "choice"])) throw invalidRequest();
    if (typeof answer.question_id !== "string" || !QUESTION_ID.test(answer.question_id)) throw invalidRequest();
    if (!["pokemon", "drug", "skip"].includes(answer.choice)) throw invalidRequest();
    return { question_id: answer.question_id, choice: answer.choice };
  });
  // A challenge token authorizes a new write; it is not part of the immutable
  // game result and must never enter its fingerprint or persisted payload.
  return { session_id: value.session_id.toLowerCase(), nickname, answers };
}

export function validateQuery(url, path) {
  if (path !== "/leaderboard") {
    if (url.search) throw invalidRequest();
    return undefined;
  }
  if ([...url.searchParams.keys()].some((key) => key !== "limit") || url.searchParams.getAll("limit").length > 1) {
    throw invalidRequest();
  }
  const limit = url.searchParams.get("limit") ?? "10";
  if (!/^(?:[1-9]|10)$/.test(limit)) throw invalidRequest();
  return Number(limit);
}
