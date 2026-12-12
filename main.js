import { fetchTop, createSession, insertEntry } from "./app/leaderboard.js";
import {
  $,
  setView,
  openRulesModal,
  openLeaderboardModal,
  renderLeaderboardTbody,
} from "./app/ui.js";
import { makeGameController } from "./app/game.js";
import { makeSubmitModal } from "./app/modals.js";

const views = {
  welcome: $("welcomeView"),
  game: $("gameView"),
  leaderboard: $("leaderboardView"),
};

async function loadTop10() {
  const setLoading = (_metaId, bodyId) => {
    const body = $(bodyId);
    if (body)
      body.innerHTML = `<tr><td colspan="6" class="muted" style="padding: 14px 12px;">…</td></tr>`;
  };

  setLoading("lbMeta", "lbTableBody");
  setLoading("lbMeta2", "lbTableBody2");

  const { data, error } = await fetchTop(10);
  if (error) {
    if ($("lbMeta")) $("lbMeta").textContent = `Ошибка: ${error.message}`;
    if ($("lbMeta2")) $("lbMeta2").textContent = `Ошибка: ${error.message}`;
    if ($("lbTableBody"))
      $("lbTableBody").innerHTML = `<tr><td colspan="6" class="muted" style="padding: 14px 12px;">Таблица временно недоступна. Попробуйте обновить позже.</td></tr>`;
    if ($("lbTableBody2"))
      $("lbTableBody2").innerHTML = `<tr><td colspan="6" class="muted" style="padding: 14px 12px;">Таблица временно недоступна. Попробуйте обновить позже.</td></tr>`;
    return;
  }

  renderLeaderboardTbody($("lbTableBody"), $("lbMeta"), data);
  renderLeaderboardTbody($("lbTableBody2"), $("lbMeta2"), data);
}

const openSubmitModal = makeSubmitModal();

const game = makeGameController({
  setView: (name) => setView(views, name),
  loadTop10,
  openSubmitModal,
  createSession,
  insertEntry: (payload) => insertEntry(payload),
});

// Wire up
const bind = (id, handler) => {
  const el = $(id);
  if (el) el.addEventListener("click", handler);
};

bind("startBtn", game.startGame);
bind("restartBtn", game.restartGame);
bind("pokemonBtn", () => game.answer("pokemon"));
bind("drugBtn", () => game.answer("drug"));
bind("submitBtn", game.submitFlow);
bind("previousBtn", game.goPrev);
bind("nextBtn", game.goNext);
bind("promptCard", (e) => {
  const sel = window.getSelection?.();
  if (sel && !sel.isCollapsed) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const isLeft = (e.clientX - rect.left) < rect.width / 2;
  if (isLeft) game.goPrev();
  else game.goNext();
});

bind("showRulesBtn", openRulesModal);
bind("rulesBtnTop", openRulesModal);
bind("leaderboardRulesBtn", openRulesModal);

bind("lbBtnTop", () =>
  openLeaderboardModal({ fetchTop: () => fetchTop(10) })
);

bind("refreshLbBtn", loadTop10);
bind("refreshLbBtn2", loadTop10);

bind("playAgainBtn", () => setView(views, "welcome"));

// init (важно: ждём init(), чтобы любые async-штуки не роняли остальной UI)
setView(views, "welcome");

(async () => {
  try {
    await game.init();
  } catch (e) {
    console.error(e);
    // UI всё равно должен жить
  } finally {
    loadTop10();
  }
})();
