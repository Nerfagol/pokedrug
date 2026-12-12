import { CONFIG } from "./config.js";
import { POKEMON } from "../data/pokemon.js";
// drugs.json is fetched dynamically (GitHub Pages friendly)
import { buildProfile } from "./profiles.js";
import { $, pct, pctNum, normalizeNick, renderSegments } from "./ui.js";

let DRUGS = [];
let imageVersion = 0;

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function loadDrugs() {
  const url = new URL("../data/drugs.json", import.meta.url);
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Failed to load drugs.json: ${r.status}`);
  const data = await r.json();
  if (!Array.isArray(data)) throw new Error("drugs.json must be an array");
  DRUGS = data;
}

function questionPool() {
  return [
    ...POKEMON.map((n) => ({ id: `pokemon:${n.toLowerCase()}`, name: n, type: "pokemon", payload: null })),
    ...DRUGS.map((d) => ({ id: `drug:${d.id}`, name: d.brand, type: "drug", payload: d })),
  ];
}

function buildDeck(maxQ) {
  const pool = questionPool();
  shuffle(pool);
  if (pool.length >= maxQ) return pool.slice(0, maxQ);
  const deck = [...pool];
  while (deck.length < maxQ) deck.push(pool[Math.floor(Math.random() * pool.length)]);
  return shuffle(deck);
}

async function pokemonArtworkUrl(pokemonName) {
  const r = await fetch(
    `https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(pokemonName.toLowerCase())}`,
    { signal: AbortSignal.timeout(8000), referrerPolicy: "no-referrer" }
  );
  if (!r.ok) return "";
  const j = await r.json();
  return j?.sprites?.other?.["official-artwork"]?.front_default || "";
}
function pubchem2dPngByCid(cid, size = "500x500") {
  return `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${encodeURIComponent(
    String(cid)
  )}/PNG?image_size=${encodeURIComponent(size)}`;
}

async function resolveImageUrl(item) {
  if (item.type === "pokemon") {
    return await pokemonArtworkUrl(item.name);
  }

  const d = item.payload;
  if (!d) return "";

  if (!d.pubchem_cid) {
    return `./assets/${d.structure_asset || "no_data.png"}`;
  }

  if (d.drug_type !== "small_molecule") {
    return "./assets/antibodies.png";
  }

  return pubchem2dPngByCid(d.pubchem_cid, "500x500");
}

function resetImage() {
  imageVersion += 1;
  const img = $("cardImage");
  img.style.display = "none";
  img.removeAttribute("src");
  img.alt = "";
  img.onload = null;
  img.onerror = null;
}

function resetDrugInfo() {
  const box = $("drugInfo");
  if (!box) return;
  box.hidden = true;
  const inn = $("drugInn");
  const sum = $("drugSummary");
  if (inn) inn.textContent = "";
  if (sum) sum.textContent = "";
}

function showDrugInfo(item) {
  const box = $("drugInfo");
  if (!box) return;

  if (item.type !== "drug" || !item.payload) {
    box.hidden = true;
    return;
  }

  const d = item.payload;

  $("drugInn").textContent = d.generic_inn ? `INN: ${d.generic_inn}` : "";
  $("drugSummary").textContent = d.summary || "";

  // Show only when we have something meaningful.
  box.hidden = !(d.generic_inn || d.summary);
}

async function revealImage(item) {
  const img = $("cardImage");
  resetImage();
  const version = imageVersion;
  img.referrerPolicy = "no-referrer";

  const setAndShow = (url, alt) =>
    new Promise((resolve) => {
      const pending = new Image();
      pending.referrerPolicy = "no-referrer";
      const finish = (loaded) => {
        clearTimeout(timer);
        pending.onload = null;
        pending.onerror = null;
        if (loaded && imageVersion === version) {
          img.alt = alt;
          img.src = url;
          img.style.display = "block";
        }
        resolve(loaded && imageVersion === version);
      };
      const timer = setTimeout(() => finish(false), 8000);
      pending.onload = () => finish(true);
      pending.onerror = () => finish(false);
      pending.src = url;
    });

  try {
    const url = await resolveImageUrl(item);
    if (!url || version !== imageVersion) return false;
    const parsed = new URL(url, document.baseURI);
    if (![location.origin, "https://raw.githubusercontent.com", "https://pubchem.ncbi.nlm.nih.gov"].includes(parsed.origin)) return false;

    const alt =
      item.type === "pokemon"
        ? "Покемон"
        : item.payload?.structure_asset || item.payload?.pubchem_cid
          ? "Химическая структура"
          : "Biologic / no structure";

    return await setAndShow(parsed.href, alt);
  } catch {
    return false;
  }
}

export function makeGameController({ setView, loadTop10, openSubmitModal, createSession, insertEntry }) {
  let gameGeneration = 0;
  const state = {
    phase: "welcome",
    mode: "question",
    maxQuestions: CONFIG.TOTAL_Q,
    indexShown: 0,
    viewIndex: 0,
    correct: 0,
    wrong: 0,
    skipped: 0,
    bestStreak: 0,
    streak: 0,
    current: null,
    deck: [],
    locked: false,
    lastSubmitAt: 0,
    starting: false,
    sessionId: null,
    turnstile: null,
    submitted: false,
    outcomes: Array(CONFIG.TOTAL_Q).fill(""),
    answers: Array(CONFIG.TOTAL_Q).fill(null),
    byType: {
      pokemon: { correct: 0, total: 0 },
      drug: { correct: 0, total: 0 },
    },
  };

  const answeredTotal = () => state.correct + state.wrong + state.skipped;

  function clearFeedbackClasses() {
    $("pokemonBtn").classList.remove("correct", "wrong", "reveal");
    $("drugBtn").classList.remove("correct", "wrong", "reveal");
  }

  function showStatus(t) {
    $("status").textContent = t || "";
  }

  function showLbStatus(t) {
    $("lbStatus").textContent = t || "";
  }

  function updateButtonLayout() {
    const isDone = state.phase === "game" && state.mode === "done";
    const grid = document.querySelector(".btnGrid");
    if (!grid) return;

    const pokemonBtn = $("pokemonBtn");
    const drugBtn = $("drugBtn");
    const skipBtn = $("skipBtn");
    const submitBtn = $("submitBtn");

    if (isDone) {
      grid.classList.add("single");
      const answersRow = document.querySelector(".btnRowAnswers");
      if (answersRow) answersRow.style.display = "none";
      if (skipBtn) skipBtn.style.display = "none";
      if (submitBtn) {
        submitBtn.style.display = "inline-flex";
        submitBtn.textContent = state.sessionId && !state.submitted ? "Сохранить результат 💾" : "Посмотреть результаты";
      }
    } else {
      grid.classList.remove("single");
      const answersRow = document.querySelector(".btnRowAnswers");
      if (answersRow) answersRow.style.display = "";
      if (skipBtn) skipBtn.style.display = "";
      if (submitBtn) {
        submitBtn.style.display = "";
        submitBtn.textContent = "С меня хватит😵‍💫";
      }
    }
  }

  function setButtonsEnabled() {
    const isGame = state.phase === "game" && !state.starting;
    const isQuestion = isGame && state.mode === "question";
    const isFeedback = isGame && state.mode === "feedback";
    const isReview = isGame && state.mode === "review";
    const canNext = isQuestion || isFeedback || isReview;
    const pokemonBtn = $("pokemonBtn");
    const drugBtn = $("drugBtn");
    const skipBtn = $("skipBtn");
    const submitBtn = $("submitBtn");
    if (pokemonBtn) pokemonBtn.disabled = !isQuestion;
    if (drugBtn) drugBtn.disabled = !isQuestion;
    if (skipBtn) skipBtn.disabled = !canNext;
    if (submitBtn) submitBtn.disabled = !(isGame && answeredTotal() >= CONFIG.MIN_SUBMIT_Q);
    if ($("previousBtn")) $("previousBtn").disabled = !isGame || state.viewIndex <= 0;
    if ($("nextBtn")) $("nextBtn").disabled = !canNext;
    updateButtonLayout();
  }

  function renderStats() {
    $("stCorrect").textContent = String(state.correct);
    $("stWrong").textContent = String(state.wrong);
    $("stSkip").textContent = String(state.skipped);
    $("stAcc").textContent = pct(state.correct, answeredTotal());
  }

  function renderProgress() {
    $("barLeft").textContent = `${state.indexShown} / ${state.maxQuestions}`;
    $("barRight").textContent = "";
    const segmentsEl = $("segments");
    const progress = state.maxQuestions ? state.indexShown / state.maxQuestions : 0;
    renderSegments(segmentsEl, progress);
    renderStats();
  }

  function showCard(item) {
    state.current = item;
    const nameEl = $("cardName");
    const hintEl = $("cardHint");
    const diagnosisEl = $("diagnosis");
    const diagnosisMessage = $("diagnosisMessage");
    nameEl.textContent = item.name;
    nameEl.style.display = "";
    hintEl.textContent = "Покемон или лекарство?";
    hintEl.style.display = "";
    if (diagnosisEl) diagnosisEl.hidden = true;
    if (diagnosisMessage) diagnosisMessage.textContent = "";
    resetImage();
    resetDrugInfo();
    clearFeedbackClasses();
    showStatus("");
  }

  function showReview(index) {
    const item = state.deck[index];
    if (!item) return;
    state.viewIndex = index;
    showCard(item);

    const ans = state.answers[index];
    if (ans) {
      state.mode = "review";
      if (ans.outcome === "skip") {
        showStatus("Пропущено.");
      } else {
        const truth = item.type;
        const correct = ans.outcome === "correct";
        markFeedback(correct, truth, ans.choice);
        showStatus(correct ? "Ок. Верно!" : `Нет. Это ${truth === "pokemon" ? "покемон" : "лекарство"}.`);
      }
      $("cardHint").textContent = "";
      showDrugInfo(item);
      void revealImage(item);
    } else {
      state.mode = "question";
      showStatus("");
      $("cardHint").textContent = "Покемон или лекарство?";
    }
    setButtonsEnabled();
    renderProgress();
  }

  function showDone() {
    state.mode = "done";
    state.current = null;
    state.viewIndex = state.maxQuestions;
    showStatus("");

    const accDrug = pctNum(state.byType.drug.correct, state.byType.drug.total);
    const accPokemon = pctNum(state.byType.pokemon.correct, state.byType.pokemon.total);
    const profile = buildProfile({ accDrug, accPokemon });
    const diagnosisText = profile.message || "-";

    const nameEl = $("cardName");
    const hintEl = $("cardHint");
    const diagnosisEl = $("diagnosis");
    const diagnosisMessage = $("diagnosisMessage");
    const diagnosisDrugAcc = $("diagnosisDrugAcc");
    const diagnosisPokemonAcc = $("diagnosisPokemonAcc");
    const diagnosisDrugRaw = $("diagnosisDrugRaw");
    const diagnosisPokemonRaw = $("diagnosisPokemonRaw");
    nameEl.textContent = "Эксперимент завершён";
    nameEl.style.display = "none";
    hintEl.textContent =
      "Зафиксируйте результат в таблице или воспроизведите эксперимент заново.";
    hintEl.style.display = "";
    if (diagnosisEl) diagnosisEl.hidden = false;
    if (diagnosisMessage) diagnosisMessage.textContent = diagnosisText;
    if (diagnosisDrugAcc) diagnosisDrugAcc.textContent = accDrug == null ? "-" : `${accDrug}%`;
    if (diagnosisPokemonAcc) diagnosisPokemonAcc.textContent = accPokemon == null ? "-" : `${accPokemon}%`;
    if (diagnosisDrugRaw)
      diagnosisDrugRaw.textContent = `(${state.byType.drug.correct}/${state.byType.drug.total})`;
    if (diagnosisPokemonRaw)
      diagnosisPokemonRaw.textContent = `(${state.byType.pokemon.correct}/${state.byType.pokemon.total})`;

    resetImage();
    const img = $("cardImage");
    img.style.display = "block";
    img.alt = "Эксперимент завершён";
    img.src = "./assets/simpsons_drugs.gif";
    resetDrugInfo();
    clearFeedbackClasses();
    setButtonsEnabled();
    renderProgress();
  }

  function showNewQuestion() {
    if (state.indexShown >= state.maxQuestions) {
      showDone();
      return;
    }
    const item = state.deck[state.indexShown];
    state.viewIndex = state.indexShown;
    state.indexShown += 1;
    state.mode = "question";
    showCard(item);
    setButtonsEnabled();
    renderProgress();
  }

  function goPrev() {
    if (state.phase !== "game" || state.starting) return;
    if (state.viewIndex <= 0) return;
    if (state.mode === "done") {
      showReview(state.maxQuestions - 1);
      return;
    }
    showReview(state.viewIndex - 1);
  }

  function goNext() {
    if (state.phase !== "game" || state.mode === "done" || state.starting) return;
    if (state.mode === "question" && !state.answers[state.viewIndex]) {
      state.skipped += 1;
      state.streak = 0;
      state.outcomes[state.viewIndex] = "skip";
      state.answers[state.viewIndex] = { outcome: "skip", choice: "skip" };
    }
    if (state.viewIndex + 1 < state.indexShown) {
      showReview(state.viewIndex + 1);
      return;
    }
    if (state.viewIndex + 1 === state.indexShown) {
      showNewQuestion();
    }
  }

  async function startGame() {
    if (state.starting) return;
    state.starting = true;
    const generation = ++gameGeneration;
    $("startBtn").disabled = true;
    $("restartBtn").disabled = true;
    if ($("startStatus")) $("startStatus").textContent = "Подготовка игры…";
    setButtonsEnabled();
    resetImage();
    try {
      if (!DRUGS.length) await loadDrugs();
      if (!DRUGS.length) throw new Error("No questions");
      let session;
      try { session = await createSession(); }
      catch { session = { error: true }; }
      if (generation !== gameGeneration) return;

      const byId = new Map(questionPool().map(item => [item.id, item]));
      const data = session?.data;
      const validSession = !session?.error && typeof data?.session_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.session_id)
        && Array.isArray(data.question_ids) && data.question_ids.length === CONFIG.TOTAL_Q
        && new Set(data.question_ids).size === CONFIG.TOTAL_Q && data.question_ids.every(id => byId.has(id));
      state.sessionId = validSession ? data.session_id : null;
      state.turnstile = validSession && data.turnstile_site_key && data.turnstile_challenge_data
        ? { siteKey: data.turnstile_site_key, challengeData: data.turnstile_challenge_data }
        : null;
      state.submitted = false;
      state.lastSubmitAt = 0;

      state.phase = "game";
      state.mode = "question";
      state.maxQuestions = CONFIG.TOTAL_Q;

      state.indexShown = 0;
      state.viewIndex = 0;
      state.correct = 0;
      state.wrong = 0;
      state.skipped = 0;
      state.streak = 0;
      state.bestStreak = 0;
      state.outcomes = Array(CONFIG.TOTAL_Q).fill("");
      state.answers = Array(CONFIG.TOTAL_Q).fill(null);
      state.byType = {
        pokemon: { correct: 0, total: 0 },
        drug: { correct: 0, total: 0 },
      };

      state.deck = validSession ? data.question_ids.map(id => byId.get(id)) : buildDeck(state.maxQuestions);
      state.current = null;
      state.locked = false;

      state.starting = false;
      setView("game");
      if ($("sessionNotice")) $("sessionNotice").textContent = validSession
        ? "Результат можно записать в таблицу лидеров в течение двух часов."
        : "Режим тренировки: таблица лидеров недоступна. Ваш результат будет показан после игры.";
      setButtonsEnabled();
      renderProgress();
      showNewQuestion();
      if ($("startStatus")) $("startStatus").textContent = "";
    } catch {
      const message = "Не удалось загрузить вопросы. Нажмите «Приступить», чтобы повторить.";
      if ($("startStatus")) $("startStatus").textContent = message;
      showStatus(message);
    } finally {
      if (generation === gameGeneration) {
        state.starting = false;
        $("startBtn").disabled = false;
        $("restartBtn").disabled = false;
        setButtonsEnabled();
      }
    }
  }

  function restartGame() {
    return startGame();
  }

  function markFeedback(correct, truthType, chosenType) {
    const chosenBtn = chosenType === "pokemon" ? $("pokemonBtn") : $("drugBtn");
    chosenBtn.classList.add(correct ? "correct" : "wrong");

    const truthBtn = truthType === "pokemon" ? $("pokemonBtn") : $("drugBtn");
    truthBtn.classList.add("reveal");
    if (!correct) truthBtn.classList.add("correct");
  }

  async function answer(choiceType) {
    if (state.phase !== "game" || state.mode !== "question" || state.locked || state.starting) return;
    if (!state.current) return;
    if (state.answers[state.viewIndex]) return;
    state.locked = true;

    const truth = state.current.type;
    const ok = choiceType === truth;

    state.byType[truth].total += 1;
    if (ok) state.byType[truth].correct += 1;

    if (ok) {
      state.correct += 1;
      state.streak += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      showStatus("Ок. Верно!");
    } else {
      state.wrong += 1;
      state.streak = 0;
      showStatus(`Нет. Это ${truth === "pokemon" ? "покемон" : "лекарство"}.`);
    }

    const idx = state.viewIndex;
    state.outcomes[idx] = ok ? "correct" : "wrong";
    state.answers[idx] = { outcome: ok ? "correct" : "wrong", choice: choiceType };

    state.mode = "feedback";
    markFeedback(ok, truth, choiceType);
    setButtonsEnabled();
    renderProgress();

    const item = state.current;
    // Load image/info without blocking next card.
    showDrugInfo(item);
    void revealImage(item);

      $("cardHint").textContent = "";
    state.locked = false;
  }

  function skip() {
    goNext();
  }

  async function submitFlow() {
    if (state.starting || state.phase !== "game") return;
    if (answeredTotal() < CONFIG.MIN_SUBMIT_Q) {
      showStatus(`Нужно минимум ${CONFIG.MIN_SUBMIT_Q} вопросов.`);
      return;
    }

    const now = Date.now();
    if (now - state.lastSubmitAt < 1500) {
      showStatus("Пожалуйста, подождите перед повторным Submit.");
      return;
    }
    state.lastSubmitAt = now;

    const total = answeredTotal();
    const accTotal = pct(state.correct, total);
    const accDrug = pctNum(state.byType.drug.correct, state.byType.drug.total);
    const accPokemon = pctNum(state.byType.pokemon.correct, state.byType.pokemon.total);
    const profile = buildProfile({ accDrug, accPokemon });
    const generation = gameGeneration;
    const sessionId = state.sessionId;
    const answers = state.answers.slice(0, total).map((answer, index) => ({
      question_id: state.deck[index].id,
      choice: answer.choice,
    }));

    openSubmitModal({
      canSubmit: Boolean(sessionId) && !state.submitted,
      turnstile: state.turnstile,
      notice: state.submitted ? "Результат уже сохранён в таблице лидеров." : "Режим тренировки: запись в таблицу недоступна, но вы можете посмотреть свой результат.",
      stats: {
        correct: state.correct,
        wrong: state.wrong,
        skipped: state.skipped,
        accTotal,
        accDrug,
        accPokemon,
        drugCorrect: state.byType.drug.correct,
        drugTotal: state.byType.drug.total,
        pokemonCorrect: state.byType.pokemon.correct,
        pokemonTotal: state.byType.pokemon.total,
        profileMessage: profile.message,
      },
      onSubmit: async (nickname, msgEl, turnstileToken) => {
        if (generation !== gameGeneration || state.submitted) {
          msgEl.textContent = "Эта игра уже завершена. Откройте результаты текущей игры.";
          return false;
        }

        const payload = {
          session_id: sessionId,
          nickname: normalizeNick(nickname),
          answers,
          ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
        };

        const { data, error } = await insertEntry(payload);
        if (generation !== gameGeneration) return true;
        if (error) {
          msgEl.textContent = error.message;
          return false;
        }

        state.submitted = true;
        msgEl.textContent = "Готово. Открываю лидерборд…";
        await loadTop10();
        if (generation !== gameGeneration) return true;
        setView("leaderboard");
        showLbStatus(
          `Результат сохранён: ${data.score} из ${data.answered}, точность ${Math.round(data.accuracy * 100)}%.`
        );
        return true;
      },
    });
  }

  async function init() {
    setView("welcome");
    setButtonsEnabled();
    renderProgress();

    try {
      await loadDrugs();
      if ($("startStatus")) $("startStatus").textContent = "";
    } catch (e) {
      console.error(e);
      if ($("startStatus")) $("startStatus").textContent = "Не удалось загрузить вопросы. Нажмите «Приступить», чтобы повторить.";
    } finally {
      $("startBtn").disabled = false;
    }
  }

  return {
    init,
    startGame,
    restartGame,
    answer,
    skip,
    goPrev,
    goNext,
    submitFlow,
  };
}
