import { fetchTop, createSession, insertEntry } from "./app/leaderboard.js";
import {
  $,
  setView,
  openRulesModal,
  openLeaderboardModal,
  openStructureModal,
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
  const render = (rows, options) => {
    renderLeaderboardTbody($("lbTableBody"), $("lbMeta"), rows, options);
    renderLeaderboardTbody($("lbTableBody2"), $("lbMeta2"), rows, options);
  };
  render([], { emptyText: "Загрузка рейтинга…" });
  const { data, error } = await fetchTop(10);
  if (error) {
    render([], { emptyText: "Таблица временно недоступна.", metaText: error.message });
    return;
  }
  render(data);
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
bind("enlargeBtn", () => openStructureModal($("cardImage")));

views.game.addEventListener("keydown", event => {
  if (document.querySelector(".overlay") || event.defaultPrevented
    || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
    || event.target.closest("input, textarea, select, [contenteditable], iframe")) return;
  if (event.key === "1" || event.key === "2") {
    event.preventDefault();
    game.answer(event.key === "1" ? "pokemon" : "drug");
  } else if (event.key === "Enter" && !event.target.closest("button, a, summary")) {
    event.preventDefault();
    game.advanceAfterAnswer();
  }
});

bind("showRulesBtn", openRulesModal);
bind("rulesBtnTop", openRulesModal);
bind("leaderboardRulesBtn", openRulesModal);

bind("lbBtnTop", () =>
  openLeaderboardModal({ fetchTop: () => fetchTop(10) })
);

bind("refreshLbBtn", loadTop10);
bind("refreshLbBtn2", loadTop10);

bind("playAgainBtn", game.startGame);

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
