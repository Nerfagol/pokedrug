import { cp, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEADERBOARD_API_URL } from "../app/config.public.js";
import { configuredHtml, publicConfig } from "./web-config.mjs";
import { generateDrugStructures } from "./drug-structures.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const extensions = { app: new Set([".js"]), data: new Set([".js", ".json"]), assets: new Set([".png", ".svg", ".gif", ".webp", ".jpg", ".jpeg", ".avif", ".ico"]) };

export async function buildSite({ source = root, destination = path.join(root, "public-dist"), apiUrl = LEADERBOARD_API_URL } = {}) {
  const html = configuredHtml(await readFile(path.join(source, "index.html"), "utf8"), apiUrl);
  const structures = await generateDrugStructures(path.join(source, "data/drugs.json"));
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  for (const name of ["main.js", "styles.css", "CNAME"]) await cp(path.join(source, name), path.join(destination, name));
  for (const [directory, allowed] of Object.entries(extensions)) {
    await mkdir(path.join(destination, directory), { recursive: true });
    for (const name of await readdir(path.join(source, directory))) {
      if (name.startsWith(".") || !allowed.has(path.extname(name))) continue;
      const entry = path.join(source, directory, name);
      if (!(await lstat(entry)).isFile()) throw new Error(`Only regular static files are allowed: ${directory}/${name}`);
      await cp(entry, path.join(destination, directory, name));
    }
  }
  for (const [name, svg] of structures) {
    await writeFile(path.join(destination, "assets", name), svg);
  }
  await writeFile(path.join(destination, "index.html"), html);
  await writeFile(path.join(destination, "app/config.public.js"), publicConfig(apiUrl));
  await writeFile(path.join(destination, ".nojekyll"), "");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSite();
  console.log(`Public frontend built at ${path.join(root, "public-dist")}`);
}
