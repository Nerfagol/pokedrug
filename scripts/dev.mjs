import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { configuredHtml, publicConfig } from "./web-config.mjs";
import { generateDrugStructures } from "./drug-structures.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.env.PORT || 4173);
const apiUrl = process.env.POKEDRUG_API_URL ?? "http://127.0.0.1:8787";
const structures = await generateDrugStructures(path.join(root, "data/drugs.json"));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".gif": "image/gif" };

http.createServer(async (request, response) => {
  try {
    if (!["GET", "HEAD"].includes(request.method)) { response.writeHead(405); response.end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!/^(index\.html|main\.js|styles\.css|CNAME|(?:app|assets|data)\/[\w.\/-]+)$/.test(relative) || relative.split("/").some(segment => segment === ".." || segment.startsWith("."))) {
      response.writeHead(404); response.end("Not found"); return;
    }
    let body;
    if (relative === "app/config.public.js") body = publicConfig(apiUrl);
    else {
      body = (relative.startsWith("assets/") && structures.get(relative.slice(7))) || await readFile(path.join(root, relative));
      if (relative === "index.html") body = configuredHtml(body.toString(), apiUrl, { allowLocal: true });
    }
    response.writeHead(200, { "Content-Type": types[path.extname(relative)] || "text/plain", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    response.writeHead(404); response.end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`PokeDrug: http://127.0.0.1:${port}`));
