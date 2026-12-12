import { readFile, writeFile } from "node:fs/promises";
import { normalizeApiUrl } from "../app/leaderboard.js";
import { configuredHtml, publicConfig } from "./web-config.mjs";

const api = normalizeApiUrl(process.argv[2]);
if (!api) throw new Error("Usage: npm run configure:api -- https://pokedrug-api.YOUR-SUBDOMAIN.workers.dev");
const index = new URL("../index.html", import.meta.url);
const html = configuredHtml(await readFile(index, "utf8"), api);
await writeFile(new URL("../app/config.public.js", import.meta.url), publicConfig(api));
await writeFile(index, html);
console.log(`Configured leaderboard API: ${api}`);
