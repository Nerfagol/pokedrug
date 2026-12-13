import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import { POKEMON } from "../../data/pokemon.js";
import drugs from "../../data/drugs.json" with { type: "json" };

const ids = [...POKEMON.map(name => `pokemon:${name.toLowerCase()}`), ...drugs.map(drug => `drug:${drug.id}`)];
const publicRow = { nickname: "LocalTester", score: 20, answered: 20, accuracy: 1, acc_drug: null, acc_pokemon: 100, max_streak: 20, created_at: "2026-12-12T12:00:00Z" };

const turnstileScript = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const testSiteKey = "1x00000000000000000000AA";

async function prepare(page, { unavailable = false, holdScores = false, turnstile = false, firstQuestion } = {}) {
  const submitted = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let sessionCount = 0;
  await page.route("https://pokeapi.co/**", route => route.fulfill({ json: { sprites: {} } }));
  await page.route("https://pubchem.ncbi.nlm.nih.gov/**", route => route.abort());
  await page.route("http://127.0.0.1:8787/**", async route => {
    const pathname = new URL(route.request().url()).pathname;
    const headers = { "access-control-allow-origin": "http://127.0.0.1:4173", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (unavailable) return route.fulfill({ status: 503, headers, json: { error: { code: "unavailable" } } });
    if (pathname === "/leaderboard") return route.fulfill({ headers, json: { data: [] } });
    if (pathname === "/sessions") {
      sessionCount++;
      const sessionId = `12345678-1234-4234-8234-${String(sessionCount).padStart(12, "0")}`;
      return route.fulfill({ headers, status: 201, json: { data: {
        session_id: sessionId,
        question_ids: firstQuestion ? [firstQuestion, ...ids.filter(id => id !== firstQuestion)] : ids,
        expires_at: new Date(Date.now() + 7200000).toISOString(),
        ...(turnstile ? {
          turnstile_site_key: testSiteKey,
          turnstile_challenge_data: createHash("sha256").update(`pokedrug:turnstile:v1:${sessionId}`).digest("hex"),
        } : {}),
      } } });
    }
    if (pathname === "/scores") {
      submitted.push(route.request().postDataJSON());
      if (holdScores) await gate;
      return route.fulfill({ headers, status: 201, json: { data: publicRow } });
    }
    return route.fulfill({ status: 404, headers });
  });
  await page.goto("/");
  await expect(page.locator("#startBtn")).toBeEnabled();
  return { submitted, release };
}

async function next(page) {
  await page.click("#nextBtn");
}

async function answerTwenty(page) {
  await page.click("#startBtn");
  await expect(page.locator("#pokemonBtn")).toBeEnabled();
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) {
      document.getElementById("pokemonBtn").click();
      document.getElementById("nextBtn").click();
    }
  });
}

test("every remote leaderboard field is rendered as inert text", async ({ page }) => {
  await prepare(page);
  await page.evaluate(async () => {
    const { renderLeaderboardTbody } = await import("/app/ui.js");
    const attack = '<img src=x onerror="window.injected=true">';
    renderLeaderboardTbody(document.getElementById("lbTableBody"), document.getElementById("lbMeta"), [{ nickname: attack, score: attack, answered: attack, accuracy: attack, acc_drug: attack, acc_pokemon: attack }]);
  });
  await expect(page.locator("#lbTableBody img")).toHaveCount(0);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

test("double Enter sends one immutable raw-answer submission without browser metadata", async ({ page }) => {
  const { submitted, release } = await prepare(page, { holdScores: true });
  await answerTwenty(page);
  await page.click("#submitBtn");
  await page.fill("#nickInput", "LocalTester");
  await page.press("#nickInput", "Enter");
  await expect.poll(() => submitted.length).toBe(1);
  await page.press("#nickInput", "Enter");
  // Let queued keyboard and fetch work run before checking for duplicates.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(submitted).toHaveLength(1);
  expect(Object.keys(submitted[0]).sort()).toEqual(["answers", "nickname", "session_id"]);
  expect(submitted[0].answers).toHaveLength(20);
  expect(submitted[0].answers[0]).toEqual({ question_id: "pokemon:pikachu", choice: "pokemon" });
  release();
  await expect(page.locator("#leaderboardView")).toBeVisible();
  await expect(page.locator(".overlay")).toHaveCount(0);
});

test("an unavailable API keeps practice play and local results usable", async ({ page }) => {
  await prepare(page, { unavailable: true });
  await answerTwenty(page);
  await expect(page.locator("#sessionNotice")).toContainText("тренировки");
  await page.click("#submitBtn");
  await expect(page.locator(".modal")).toContainText("Статистика сессии");
  await expect(page.locator("#okBtn")).toHaveCount(0);
  await expect(page.locator("#nickInput")).toHaveCount(0);
});

test("Turnstile starts on Send, keeps results on failure, and submits once after verification", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  let loads = 0;
  await page.route(url => url.href === turnstileScript, route => {
    loads++;
    if (loads === 1) return route.abort();
    return route.fulfill({ contentType: "text/javascript", body: `
      window.turnstile = {
        render(container, options) {
          window.challenge = { siteKey: options.sitekey, appearance: options.appearance, size: options.size, action: options.action, challengeData: options.cData };
          const button = document.createElement('button');
          button.id = 'test-turnstile-checkbox';
          button.textContent = 'Verify';
          button.onclick = () => options.callback('local-test-token');
          container.append(button);
          return button.id;
        },
        remove(id) { document.getElementById(id)?.remove(); }
      };
    ` });
  });
  const { submitted } = await prepare(page, { turnstile: true });
  await answerTwenty(page);
  await page.click("#submitBtn");
  await page.fill("#nickInput", "LocalTester");
  expect(loads).toBe(0);
  await page.click("#okBtn");
  await expect(page.locator("#modalMsg")).toContainText("Не удалось пройти проверку");
  await expect(page.locator("#nickInput")).toHaveValue("LocalTester");
  await expect(page.getByRole("dialog")).toContainText("Статистика сессии");
  expect(submitted).toHaveLength(0);
  await page.click("#okBtn");
  await expect(page.locator("#test-turnstile-checkbox")).toBeVisible();
  await expect(page.locator("#okBtn")).toBeDisabled();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement.closest(".modal") !== null)).toBe(true);
  await page.press("#nickInput", "Enter");
  expect(submitted).toHaveLength(0);
  const challenge = await page.evaluate(() => window.challenge);
  const sessionId = "12345678-1234-4234-8234-000000000001";
  expect(challenge).toEqual({
    siteKey: testSiteKey,
    appearance: "interaction-only",
    size: "compact",
    action: "save_score",
    challengeData: createHash("sha256").update(`pokedrug:turnstile:v1:${sessionId}`).digest("hex"),
  });
  await page.click("#test-turnstile-checkbox");
  await expect(page.locator("#leaderboardView")).toBeVisible();
  expect(submitted).toHaveLength(1);
  expect(submitted[0]).toMatchObject({ turnstile_token: "local-test-token", session_id: sessionId, nickname: "LocalTester" });
});

test("advancing past an unanswered question records a skip", async ({ page }) => {
  await prepare(page);
  await page.click("#startBtn");
  await expect(page.locator("#pokemonBtn")).toBeEnabled();
  await expect(page.locator("#nextBtn")).toHaveText("Пропустить");
  await next(page);
  await expect(page.locator("#stSkip")).toHaveText("1");
  await expect(page.locator("#barLeft")).toHaveText("2 / 100");
});

test("a combination card reveals a local SVG with separate active ingredients", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page, { firstQuestion: "drug:7" });
  await page.click("#startBtn");
  await expect(page.locator("#cardImage")).toBeHidden();
  await page.click("#drugBtn");
  const image = page.locator("#cardImage");
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /\/assets\/drug-7\.svg$/);
  await expect(image).toHaveAttribute("alt", /Дротаверин/);
  await image.click({ position: { x: 180, y: 30 } });
  await expect(page.locator("#cardName")).toHaveText("Pentalgin");
  await page.getByRole("button", { name: "Увеличить структуру" }).click();
  await expect(page.getByRole("dialog").getByRole("img")).toHaveAttribute("src", /\/assets\/drug-7\.svg$/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Увеличить структуру" })).toBeFocused();
  const svg = await request.get("/assets/drug-7.svg");
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  const text = await svg.text();
  for (const label of ["Парацетамол", "Напроксен", "Кофеин", "Дротаверин", "Фенирамин"]) {
    expect(text).toContain(label);
  }
});

test("keyboard play keeps navigation deliberate and displays the current streak", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.locator("#startBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#cardName")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#barLeft")).toHaveText("1 / 100");
  await page.keyboard.press("1");
  await expect(page.locator("#status")).toContainText("Верно");
  await expect(page.locator("#nextBtn")).toHaveText("Следующий вопрос");
  await expect(page.locator("#stStreak")).toHaveText("1");
  await page.keyboard.press("Enter");
  await expect(page.locator("#barLeft")).toHaveText("2 / 100");
  await page.keyboard.press("1");
  await expect(page.locator("#stStreak")).toHaveText("2");
  await page.keyboard.press("Enter");
  await page.click("#nextBtn");
  await expect(page.locator("#stStreak")).toHaveText("0");
});

test("mobile leaderboard reveals category details without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("http://127.0.0.1:8787/leaderboard?limit=10", route => route.fulfill({
    headers: { "access-control-allow-origin": "http://127.0.0.1:4173" },
    json: { data: [{ ...publicRow, nickname: "LongNicknameForCheck" }] },
  }));
  await page.goto("/");
  await page.click("#lbBtnTop");
  const dialog = page.getByRole("dialog");
  const row = dialog.locator(".ranking-mobile details").first();
  await expect(row).toContainText("LongNicknameForCheck");
  await expect(row.getByText("Покемоны: 100%")).toBeHidden();
  await row.locator("summary").click();
  await expect(row.getByText("Покемоны: 100%")).toBeVisible();
  expect(await dialog.evaluate(box => box.scrollWidth <= box.clientWidth)).toBe(true);
});

test("a late image cannot reveal artwork on a later unanswered card", async ({ page }) => {
  await prepare(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let requested = false;
  await page.route("https://pokeapi.co/**", async route => {
    requested = true;
    await gate;
    return route.fulfill({ json: { sprites: { other: { "official-artwork": { front_default: "http://127.0.0.1:4173/assets/favicon.png" } } } } });
  });
  await page.click("#startBtn");
  await page.click("#pokemonBtn");
  await expect.poll(() => requested).toBe(true);
  await next(page);
  const name = await page.locator("#cardName").textContent();
  release();
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#cardName")).toHaveText(name);
  await expect(page.locator("#cardImage")).toBeHidden();
});

test("a completed old submission does not replace a restarted game", async ({ page }) => {
  const { submitted, release } = await prepare(page, { holdScores: true });
  await answerTwenty(page);
  await page.click("#submitBtn");
  await page.fill("#nickInput", "LocalTester");
  await page.press("#nickInput", "Enter");
  await expect.poll(() => submitted.length).toBe(1);
  await page.click("#modalCloseBtn");
  await page.click("#restartBtn");
  await expect(page.locator("#stCorrect")).toHaveText("0");
  release();
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#gameView")).toBeVisible();
  await expect(page.locator("#barLeft")).toHaveText("1 / 100");
});

test("local development server does not expose private Worker or database files", async ({ request }) => {
  for (const url of ["/worker/index.js", "/wrangler.jsonc", "/.dev.vars", "/.git/config", "/package.json"]) {
    expect((await request.get(url)).status()).toBe(404);
  }
});
