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

export function renderLeaderboardTbody(tbodyEl, metaEl, rows) {
  if (!tbodyEl) return;
  tbodyEl.replaceChildren();
  if (!Array.isArray(rows) || !rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "muted";
    td.textContent = "Данных пока нет.";
    tr.append(td);
    tbodyEl.append(tr);
    if (metaEl) metaEl.textContent = "Пусто";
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
  });
}

export function openModal({ title, bodyHtml }) {
  const previousFocus = document.activeElement;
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

  const close = () => {
    if (lifecycle.signal.aborted) return;
    lifecycle.abort();
    overlay.remove();
    if (previousFocus?.isConnected && previousFocus.checkVisibility()) previousFocus.focus();
  };
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  box.querySelector("#modalCloseBtn").addEventListener("click", close);
  overlay.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); close(); }
    if (event.key !== "Tab") return;
    const focusable = [...box.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href], iframe:not([tabindex='-1']), [tabindex='0']")]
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
          <li>Навигация по тапу справа или слева от карточки.</li>
          <li>Посмотреть результаты можно после <b>${CONFIG.MIN_SUBMIT_Q}</b> вопросов.</li>
          <li>Сортировка в таблице лидеров: <b>Очки → Ответы → Общая точность</b>.</li>
          <li>В таблице публично сохраняются псевдоним и результаты. Игровая сессия действует два часа; её данные удаляются при следующей ежечасной очистке. Мы не сохраняем IP-адрес и данные браузера в игровой базе.</li>
          <li>При отправке результата Cloudflare Turnstile проверяет браузер. <a href="https://www.cloudflare.com/turnstile-privacy-policy/">Конфиденциальность проверки</a>.</li>
        </ul>
      </div>
    `,
  });
}

export async function openLeaderboardModal({ fetchTop }) {
  const { box } = openModal({
    title: "Таблица лидеров (Топ-10)",
    bodyHtml: `
      <div class="muted" id="lbModalMeta" style="margin-bottom:10px;"></div>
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

  const { data, error } = await fetchTop();
  if (error) {
    meta.textContent = `Ошибка: ${error.message}`;
    tbody.innerHTML = `<tr><td colspan="6" class="muted" style="padding: 14px 12px;">Не удалось загрузить таблицу.</td></tr>`;
    return;
  }

  renderLeaderboardTbody(tbody, meta, data);
}
