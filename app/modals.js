import { openModal, normalizeNick, escapeHtml } from "./ui.js";
import { verifyTurnstile } from "./turnstile.js";

export function makeSubmitModal() {
  function openSubmitModal({ stats, onSubmit, canSubmit = true, notice = "", turnstile }) {
    const accDrugStr = stats.accDrug == null ? "—" : `${stats.accDrug}%`;
    const accPokemonStr = stats.accPokemon == null ? "—" : `${stats.accPokemon}%`;

    const { box, close, signal } = openModal({
      title: "Результаты игры",
      bodyHtml: `
        <div class="muted" style="margin-bottom:8px;">Статистика сессии</div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <div class="pill"><span class="dot ok"></span><span>Верно:</span><span class="mono">${stats.correct}</span></div>
          <div class="pill"><span class="dot bad"></span><span>Ошибка:</span><span class="mono">${stats.wrong}</span></div>
          <div class="pill"><span class="dot sk"></span><span>Пропущено:</span><span class="mono">${stats.skipped}</span></div>
          <div class="pill"><span>Общая точность:</span><span class="mono">${stats.accTotal}</span></div>
          <div class="pill"><span>Лучшая серия:</span><span class="mono">${stats.bestStreak}</span></div>
        </div>

        <div class="muted" style="margin:12px 0 8px;">Разбивка по типам</div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <div class="pill"><span>💊 Препараты:</span><span class="mono">${accDrugStr}</span><span class="muted">(${stats.drugCorrect}/${stats.drugTotal})</span></div>
          <div class="pill"><span>⚡ Покемоны:</span><span class="mono">${accPokemonStr}</span><span class="muted">(${stats.pokemonCorrect}/${stats.pokemonTotal})</span></div>
        </div>

        <div class="quote"><span class="muted">Диагноз по результатам:</span><br><b>${escapeHtml(stats.profileMessage)}</b></div>

        ${canSubmit ? `
        <div class="muted" style="margin-top:12px;">Введите псевдоним для лидерборда (до 20 символов).</div>
        <div class="field">
          <label for="nickInput">Псевдоним</label>
          <input id="nickInput" type="text" maxlength="20" placeholder="EAP" autocomplete="nickname" />
        </div>
        ${turnstile ? '<div id="turnstileChallenge"></div>' : ''}
        <div class="btnRow" style="justify-content:flex-end; margin-top: 12px;">
          <button id="cancelBtn">Отмена</button>
          <button id="okBtn" class="primary">Отправить</button>
        </div>
        ` : `<p class="muted">${escapeHtml(notice || "Режим тренировки: результат сохраняется только на этом экране.")}</p><button id="cancelBtn">Закрыть</button>`}
        <div id="modalMsg" class="muted" role="status" style="margin-top:10px; min-height:18px;"></div>
      `,
    });

    const input = box.querySelector("#nickInput");
    const msg = box.querySelector("#modalMsg");
    const okBtn = box.querySelector("#okBtn");
    const cancelBtn = box.querySelector("#cancelBtn");

    cancelBtn.addEventListener("click", close);
    if (!canSubmit) return;
    input.focus();

    let pending = false;
    let completed = false;
    const doSubmit = async () => {
      if (pending || completed || !box.isConnected) return;
      pending = true;
      const nick = normalizeNick(input.value);
      if (document.activeElement === okBtn) cancelBtn.focus();
      okBtn.disabled = true;
      input.readOnly = true;
      try {
        let token;
        if (turnstile) {
          msg.textContent = "Проверка перед отправкой…";
          try {
            token = await verifyTurnstile(box.querySelector("#turnstileChallenge"), {
              ...turnstile,
              signal,
              onInteraction: () => {
                if (!signal.aborted) msg.textContent = "Отметьте галочку, чтобы отправить результат.";
              },
            });
          } catch {
            if (!signal.aborted) msg.textContent = "Не удалось пройти проверку. Нажмите «Отправить», чтобы повторить.";
            return;
          }
        }
        if (signal.aborted) return;
        msg.textContent = "Отправка…";
        completed = (await onSubmit(nick, msg, token)) === true;
        if (completed && !signal.aborted) {
          close();
          const savedStatus = document.getElementById("lbStatus");
          if (savedStatus?.checkVisibility()) savedStatus.focus();
        }
      } catch {
        msg.textContent = "Не удалось отправить результат. Попробуйте ещё раз.";
      } finally {
        pending = false;
        okBtn.disabled = completed;
        input.readOnly = completed;
      }
    };

    okBtn.addEventListener("click", doSubmit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); doSubmit(); }
    });
  }

  return openSubmitModal;
}
