import { readFile } from "node:fs/promises";

const text = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
// This project's JSONC configuration has only whole-line comments.
const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));
const db = config.d1_databases?.find(binding => binding.binding === "DB");
if (!db || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(db.database_id) || db.database_id === "00000000-0000-0000-0000-000000000000") {
  throw new Error("Create D1 and set the production DB database_id in wrangler.jsonc before deployment.");
}
const origins = config.vars?.ALLOWED_ORIGINS?.split(",") || [];
if (!origins.length || origins.some(origin => !origin.startsWith("https://") || new URL(origin).origin !== origin)) {
  throw new Error("Production ALLOWED_ORIGINS must contain exact HTTPS origins.");
}
console.log("Production database ID and allowed origins are configured.");
