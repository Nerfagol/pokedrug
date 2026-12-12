import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const wrangler = path.join(root, "node_modules/wrangler/bin/wrangler.js");
const state = await mkdtemp(path.join(tmpdir(), "pokedrug-test-d1-"));
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG_PATH: path.join(root, ".wrangler/logs"), WRANGLER_HIDE_BANNER: "true" };
let child;

function run(args) {
  child = spawn(process.execPath, [wrangler, ...args], { cwd: root, env, stdio: "inherit" });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(signal ? 1 : code));
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child?.kill(signal));

try {
  const migrated = await run(["d1", "migrations", "apply", "pokedrug", "--local", "--env", "local", "--persist-to", state]);
  if (migrated !== 0) throw new Error("Local test migration failed.");
  process.exitCode = await run(["dev", "--env", "local", "--port", "8787", "--ip", "127.0.0.1", "--persist-to", state]);
} finally {
  await rm(state, { recursive: true, force: true });
}
