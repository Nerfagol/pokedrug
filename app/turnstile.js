const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading;

function loadTurnstile() {
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error("Turnstile failed to load"));
    };
    const timeout = setTimeout(fail, 10_000);
    script.onerror = fail;
    script.onload = () => {
      if (typeof window.turnstile?.render !== "function") return fail();
      clearTimeout(timeout);
      resolve(window.turnstile);
    };
    document.head.append(script);
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export async function verifyTurnstile(container, { siteKey, challengeData, signal, onInteraction }) {
  const turnstile = await loadTurnstile();
  signal.throwIfAborted();
  let widgetId;
  let timeout;
  let fail;
  try {
    return await new Promise((resolve, reject) => {
      fail = () => reject(new Error("Turnstile verification did not complete"));
      signal.addEventListener("abort", fail, { once: true });
      timeout = setTimeout(fail, 120_000);
      widgetId = turnstile.render(container, {
        sitekey: siteKey,
        cData: challengeData,
        action: "save_score",
        appearance: "interaction-only",
        size: container.clientWidth >= 300 ? "flexible" : "compact",
        language: "ru",
        retry: "never",
        "refresh-expired": "never",
        "refresh-timeout": "never",
        "before-interactive-callback": onInteraction,
        "error-callback": () => { fail(); return true; },
        "expired-callback": fail,
        "timeout-callback": fail,
        "unsupported-callback": fail,
        callback: token => typeof token === "string" && token ? resolve(token) : fail(),
      });
    });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", fail);
    if (widgetId != null) turnstile.remove(widgetId);
  }
}
