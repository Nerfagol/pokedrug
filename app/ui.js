import { CONFIG } from "./config.js";

export const $ = (id) => document.getElementById(id);

export function setView(views, name) {
  for (const k of Object.keys(views)) views[k].hidden = k !== name;
}

export function pct(n, d) {
  if (!d) return "0%";
  return Math.round((n / d) * 100) + "%";
}

export function pctNum(n, d) {
  if (!d) return null;
  return Math.round((n / d) * 100);
}

export function normalizeNick(raw) {
  const s = String(raw || "").trim().normalize("NFC");
  if (!s) return "anon";
  return Array.from(s.replace(/[^\p{L}\p{N}_-]/gu, "")).slice(0, 20).join("") || "anon";
}

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function ensureSegments(containerEl) {
  if (!containerEl || containerEl.dataset.ready) return;
  containerEl.innerHTML = "";
  containerEl.dataset.ready = "1";
}

export function renderSegments(containerEl, progress = 0) {
  if (!containerEl) return;
  ensureSegments(containerEl);
  const safe = Math.max(0, Math.min(1, progress));
  containerEl.style.setProperty("--progress", `${safe * 100}%`);
}

export function renderSplit(accDrug, accPokemon) {
  const d = accDrug == null ? "-" : String(accDrug);
  const p = accPokemon == null ? "-" : String(accPokemon);
  return `💊${d}/⚡${p}`;
}

export function renderLeaderboardTbody(tbodyEl, metaEl, rows, { emptyText = "Данных пока нет.", metaText = "" } = {}) {
  if (!tbodyEl) return;
  const table = tbodyEl.closest("table");
  table.parentElement.classList.add("ranking-table");
  let mobile = table.parentElement.querySelector(".ranking-mobile");
  if (!mobile) {
    mobile = document.createElement("ol");
    mobile.className = "ranking-mobile";
    mobile.setAttribute("aria-label", "Рейтинг игроков");
    table.after(mobile);
  }
  tbodyEl.replaceChildren();
  mobile.replaceChildren();
  if (!Array.isArray(rows) || !rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "muted";
    td.textContent = emptyText;
    tr.append(td);
    tbodyEl.append(tr);
    const empty = document.createElement("li");
    empty.textContent = td.textContent;
    mobile.append(empty);
    if (metaEl) metaEl.textContent = metaText;
    return;
  }
  if (metaEl) metaEl.textContent = "";
  rows.slice(0, 10).forEach((entry, i) => {
    const e = entry && typeof entry === "object" ? entry : {};
    const acc = typeof e.accuracy === "number" && Number.isFinite(e.accuracy) ? `${Math.round(e.accuracy * 100)}%` : "—";
    const values = [`#${i + 1}`, e.nickname || "anon", e.score ?? "—", e.answered ?? "—", acc, renderSplit(e.acc_drug, e.acc_pokemon)];
    const tr = document.createElement("tr");
    values.forEach((value, column) => {
      const td = document.createElement("td");
      if (column !== 1) td.className = "num";
      td.textContent = String(value);
      tr.append(td);
    });
    tbodyEl.append(tr);
    const li = document.createElement("li");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const rank = document.createElement("span");
    const name = document.createElement("strong");
    const score = document.createElement("span");
    rank.textContent = `#${i + 1}`;
    name.textContent = e.nickname || "anon";
    score.textContent = `${e.score ?? "—"} очк. · ${acc}`;
    summary.append(rank, name, score);
    const breakdown = document.createElement("div");
    breakdown.className = "ranking-breakdown";
    for (const [label, value] of [
      ["Вопросов", e.answered ?? "—"],
      ["Лекарства", e.acc_drug == null ? "—" : `${e.acc_drug}%`],
      ["Покемоны", e.acc_pokemon == null ? "—" : `${e.acc_pokemon}%`],
    ]) {
      const field = document.createElement("span");
      field.textContent = `${label}: ${value}`;
      breakdown.append(field);
    }
    details.append(summary, breakdown);
    li.append(details);
    mobile.append(li);
  });
}

export function openModal({ title, bodyHtml }) {
  const previousFocus = document.activeElement;
  const background = document.querySelector(".wrap");
  const wasInert = background.inert;
  const lifecycle = new AbortController();
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  const box = document.createElement("div");
  box.className = "modal";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  box.innerHTML = `
    <div class="modalHeader">
      <div class="t">${escapeHtml(title)}</div>
      <button id="modalCloseBtn" class="ghostBtn" style="min-height:40px; padding:10px 12px;">Закрыть</button>
    </div>
    <div class="modalBody">${bodyHtml}</div>
  `;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  background.inert = true;

  const close = () => {
    if (lifecycle.signal.aborted) return;
    lifecycle.abort();
    overlay.remove();
    background.inert = wasInert;
    if (previousFocus?.isConnected && previousFocus.checkVisibility()) previousFocus.focus();
  };
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  box.querySelector("#modalCloseBtn").addEventListener("click", close);
  overlay.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); close(); }
    if (event.key !== "Tab") return;
    const focusable = [...box.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href], details > summary, iframe:not([tabindex='-1']), [tabindex='0']")]
      .filter(element => element.checkVisibility());
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  box.querySelector("#modalCloseBtn").focus();

  return { overlay, box, close, signal: lifecycle.signal };
}

export function openRulesModal() {
  openModal({
    title: "📃 Правила",
    bodyHtml: `
      <div class="muted">
        <ul>
          <li>Выбирайте: <b>⚡ Покемон</b> или <b>💊 Лекарство</b>.</li>
          <li>После ответа нажмите «Следующий вопрос». «Назад» открывает предыдущую карточку, «Пропустить» идёт дальше без ответа.</li>
          <li>С клавиатуры: <kbd>1</kbd> — покемон, <kbd>2</kbd> — лекарство, <kbd>Enter</kbd> — следующий вопрос после ответа.</li>
          <li>Посмотреть результаты можно после <b>${CONFIG.MIN_SUBMIT_Q}</b> вопросов.</li>
          <li>Сортировка в таблице лидеров: <b>Очки → Ответы → Общая точность</b>.</li>
          <li>В таблице публично сохраняются псевдоним и результаты. Игровая сессия действует два часа; её данные удаляются при следующей ежечасной очистке. Мы не сохраняем IP-адрес и данные браузера в игровой базе.</li>
          <li>При отправке результата Cloudflare Turnstile проверяет браузер. <a href="https://www.cloudflare.com/turnstile-privacy-policy/">Конфиденциальность проверки</a>.</li>
        </ul>
      </div>
    `,
  });
}

export function openStructureModal(preview) {
  if (!preview.src || !preview.complete || !preview.naturalWidth) return;
  const { box } = openModal({
    title: "Химическая структура",
    bodyHtml: `
      <div class="structure-toolbar">
        <span id="zoomHint" class="muted" role="status" hidden>Прокрутите схему, чтобы увидеть детали.</span>
        <button type="button" id="structureZoom" class="ghostBtn" aria-pressed="false">Масштаб 2×</button>
      </div>
      <div class="structure-image" role="region" tabindex="0" aria-label="Схема молекул"></div>
    `,
  });
  box.classList.add("structure-modal");
  const container = box.querySelector(".structure-image");
  const image = document.createElement("img");
  image.src = preview.src;
  image.alt = preview.alt;
  container.append(image);
  const zoom = box.querySelector("#structureZoom");
  zoom.addEventListener("click", () => {
    const enlarged = container.classList.toggle("enlarged");
    zoom.setAttribute("aria-pressed", String(enlarged));
    zoom.textContent = enlarged ? "Вписать в экран" : "Масштаб 2×";
    box.querySelector("#zoomHint").hidden = !enlarged;
    if (!enlarged) container.scrollLeft = 0;
  });
}

export async function openLeaderboardModal({ fetchTop }) {
  const { box, signal } = openModal({
    title: "Таблица лидеров (Топ-10)",
    bodyHtml: `
      <div class="muted" id="lbModalMeta" role="status"></div>
      <div class="tableWrap" style="margin-top: 0;">
        <div style="overflow:auto;">
          <table>
            <thead>
              <tr>
                <th style="width:70px;">#</th>
                <th>Псевдоним</th>
                <th style="width:120px;">Очки</th>
                <th style="width:120px;">Ответы</th>
                <th style="width:140px;">Общая точность</th>
                <th style="width:140px;">По категориям</th>
              </tr>
            </thead>
            <tbody id="lbModalBody">
              <tr><td colspan="6" class="muted" style="padding: 14px 12px;">…</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `,
  });

  const meta = box.querySelector("#lbModalMeta");
  const tbody = box.querySelector("#lbModalBody");

  renderLeaderboardTbody(tbody, meta, [], { emptyText: "Загрузка рейтинга…" });
  const { data, error } = await fetchTop();
  if (signal.aborted) return;
  if (error) {
    renderLeaderboardTbody(tbody, meta, [], { emptyText: "Не удалось загрузить таблицу.", metaText: error.message });
    return;
  }

  renderLeaderboardTbody(tbody, meta, data);
}
