import { test, expect } from "@playwright/test";
import { POKEMON } from "../../data/pokemon.js";

test("real Worker and D1 accept gameplay, deduplicate retries and protect private fields", async ({ page, request }) => {
  await page.route("https://pokeapi.co/**", route => route.fulfill({ json: { sprites: {} } }));
  await page.route("https://pubchem.ncbi.nlm.nih.gov/**", route => route.abort());
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  let submission;
  page.on("request", req => {
    if (req.url() === "http://127.0.0.1:8787/scores" && req.method() === "POST") submission = req.postDataJSON();
  });
  await page.goto("/");
  await page.click("#startBtn");
  await expect(page.locator("#sessionNotice")).toContainText("двух часов");
  await expect(page.locator("#pokemonBtn")).toBeEnabled();
  await page.evaluate(pokemon => {
    const names = new Set(pokemon);
    for (let i = 0; i < 20; i++) {
      const name = document.getElementById("cardName").textContent;
      document.getElementById(names.has(name) ? "pokemonBtn" : "drugBtn").click();
      document.getElementById("nextBtn").click();
    }
  }, POKEMON);
  await expect(page.locator("#stCorrect")).toHaveText("20");
  await page.click("#submitBtn");
  await page.fill("#nickInput", "RuntimeTest");
  await page.click("#okBtn");
  await expect(page.locator("#leaderboardView")).toBeVisible();
  await expect(page.locator("#lbTableBody2")).toContainText("RuntimeTest");
  await expect(page.locator("#lbStatus")).toContainText("20 из 20");
  await expect(page.locator("#lbStatus")).toBeFocused();
  expect(browserErrors).toEqual([]);

  const headers = { Origin: "http://127.0.0.1:4173" };
  const retries = await Promise.all([
    request.post("http://127.0.0.1:8787/scores", { headers, data: submission }),
    request.post("http://127.0.0.1:8787/scores", { headers, data: submission }),
  ]);
  expect(retries.map(response => response.status())).toEqual([200, 200]);
  const changed = await request.post("http://127.0.0.1:8787/scores", { headers, data: { ...submission, nickname: "Changed" } });
  expect(changed.status()).toBe(409);
  const forged = await request.post("http://127.0.0.1:8787/scores", { headers, data: { ...submission, score: 100 } });
  expect(forged.status()).toBe(400);

  const leaderboard = await request.get("http://127.0.0.1:8787/leaderboard?limit=10");
  expect(leaderboard.status()).toBe(200);
  const { data } = await leaderboard.json();
  expect(data.filter(row => row.nickname === "RuntimeTest")).toHaveLength(1);
  expect(Object.keys(data[0]).sort()).toEqual(["acc_drug", "acc_pokemon", "accuracy", "answered", "created_at", "max_streak", "nickname", "score"]);
  expect(data[0].score).toBe(20);
  expect(leaderboard.headers()["cache-control"]).toBe("no-store");

  const blocked = await request.post("http://127.0.0.1:8787/sessions", { headers: { Origin: "https://untrusted.example" }, data: {} });
  expect(blocked.status()).toBe(403);
  expect(blocked.headers()["access-control-allow-origin"]).toBeUndefined();
});
