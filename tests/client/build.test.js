import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("public build includes only browser assets and pins the configured API in CSP", async (t) => {
  const { buildSite } = await import("../../scripts/build.mjs");
  const fixture = await mkdtemp(path.join(tmpdir(), "pokedrug-build-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const source = path.join(fixture, "source");
  const destination = path.join(fixture, "site");
  for (const directory of ["app", "assets", "data", "worker", ".wrangler", "node_modules"]) await mkdir(path.join(source, directory), { recursive: true });
  const files = {
    "index.html": "<html><head></head><body>Quiz</body></html>",
    "main.js": "export {};", "styles.css": "body{}", "CNAME": "pokedrug.com",
    "app/config.public.js": "export const LEADERBOARD_API_URL = '';",
    "app/game.js": "export {};", "assets/icon.svg": "<svg></svg>", "data/drugs.json": "[]",
    "worker/index.js": "private worker", ".dev.vars": "PRIVATE_VALUE=not-a-real-secret",
    ".wrangler/state.sqlite": "private database", "app/.dev.vars": "private app settings",
    "node_modules/tool.js": "development dependency",
  };
  for (const [file, contents] of Object.entries(files)) await writeFile(path.join(source, file), contents);
  await buildSite({ source, destination, apiUrl: "https://pokedrug-api.example.workers.dev" });
  assert.deepEqual((await readdir(destination)).sort(), [".nojekyll", "CNAME", "app", "assets", "data", "index.html", "main.js", "styles.css"].sort());
  assert.deepEqual((await readdir(path.join(destination, "app"))).sort(), ["config.public.js", "game.js"]);
  const html = await readFile(path.join(destination, "index.html"), "utf8");
  assert.match(html, /connect-src 'self' https:\/\/pokeapi\.co https:\/\/pokedrug-api\.example\.workers\.dev;/);
  const config = await readFile(path.join(destination, "app/config.public.js"), "utf8");
  assert.match(config, /https:\/\/pokedrug-api\.example\.workers\.dev/);
});
