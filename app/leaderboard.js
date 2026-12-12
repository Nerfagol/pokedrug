import { LEADERBOARD_API_URL } from "./config.public.js";

const messages = {
  not_configured: "Таблица лидеров пока недоступна. Можно играть в режиме тренировки.",
  unavailable: "Не удалось связаться с таблицей лидеров. Попробуйте позже.",
  rate_limited: "Слишком много запросов. Подождите минуту и попробуйте снова.",
  session_expired: "Время этой игровой сессии истекло. Начните новую игру для записи результата.",
  session_not_found: "Игровая сессия недоступна. Начните новую игру.",
  conflict: "Результат этой сессии уже сохранён. Начните новую игру для нового результата.",
  invalid_request: "Не удалось проверить результат. Начните новую игру.",
  forbidden: "Запись результата с этого сайта недоступна.",
  verification_required: "Для сохранения нужна проверка Cloudflare. Обновите страницу и начните новую игру.",
  verification_failed: "Проверка Cloudflare не пройдена. Нажмите «Отправить», чтобы повторить.",
  verification_unavailable: "Проверка Cloudflare временно недоступна. Попробуйте отправить результат позже.",
};

export function normalizeApiUrl(value, { allowLocal = false } = {}) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value);
    const local = allowLocal && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return "";
    if (url.username || url.password || url.search || url.hash) return "";
    // This Worker exposes routes at its origin, not beneath an arbitrary prefix.
    if (url.pathname !== "/") return "";
    return url.origin;
  } catch {
    return "";
  }
}

export function createLeaderboardClient({ baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 8000, allowLocal = false } = {}) {
  const api = normalizeApiUrl(baseUrl, { allowLocal });
  const failure = (code) => ({ data: null, error: { code, message: messages[code] || messages.unavailable } });

  async function request(path, payload) {
    if (!api) return failure("not_configured");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${api}${path}`, {
        method: payload === undefined ? "GET" : "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: payload === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const result = await response.json();
      if (!response.ok) return failure(typeof result?.error?.code === "string" ? result.error.code : "unavailable");
      if (!result || typeof result !== "object" || !Object.hasOwn(result, "data") || result.error || result.data == null) return failure("unavailable");
      return { data: result.data, error: null };
    } catch {
      return failure("unavailable");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async fetchTop(limit = 10) {
      const count = Number.isInteger(limit) ? Math.max(1, Math.min(10, limit)) : 10;
      const result = await request(`/leaderboard?limit=${count}`);
      if (!result.error && !Array.isArray(result.data)) return failure("unavailable");
      return result.error ? result : { data: result.data.slice(0, count), error: null };
    },
    createSession: () => request("/sessions", {}),
    insertEntry: (payload) => request("/scores", payload),
  };
}

const allowLocal = typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const client = createLeaderboardClient({ baseUrl: LEADERBOARD_API_URL, allowLocal });
export const fetchTop = client.fetchTop;
export const createSession = client.createSession;
export const insertEntry = client.insertEntry;
