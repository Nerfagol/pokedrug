import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

// Keep SQL execution real: only adapt SQLite's result shape to the D1 API.
export function createDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  const directory = new URL("../../../migrations/", import.meta.url);
  for (const file of readdirSync(directory).filter((name) => name.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(new URL(file, directory), "utf8"));
  }

  const DB = {
    prepare(sql) {
      let parameters = [];
      return {
        bind(...values) {
          parameters = values;
          return this;
        },
        async first(column) {
          const row = sqlite.prepare(sql).get(...parameters);
          if (!row) return null;
          return column ? row[column] : { ...row };
        },
        async all() {
          const results = sqlite.prepare(sql).all(...parameters).map((row) => ({ ...row }));
          return { success: true, results, meta: {} };
        },
        async run() {
          const result = sqlite.prepare(sql).run(...parameters);
          return {
            success: true,
            results: [],
            meta: { changes: result.changes, last_row_id: result.lastInsertRowid },
          };
        },
      };
    },
  };
  return { DB, sqlite };
}

export function createLimiter(limit = 1000) {
  const counts = new Map();
  return {
    counts,
    async limit({ key }) {
      const count = (counts.get(key) || 0) + 1;
      counts.set(key, count);
      return { success: count <= limit };
    },
  };
}

export function createEnvironment(t, overrides = {}) {
  const { DB, sqlite } = createDatabase();
  t.after(() => sqlite.close());
  const env = {
    DB,
    ALLOWED_ORIGINS: "https://pokedrug.com,https://nerfagol.github.io",
    TURNSTILE_MODE: "off",
    READ_LIMITER: createLimiter(),
    SESSION_LIMITER: createLimiter(),
    SCORE_LIMITER: createLimiter(),
    ...overrides,
  };
  return { env, sqlite };
}
