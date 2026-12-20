import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const child = process.argv[2] === "worker";
if (!child) {
  fs.mkdirSync("work", { recursive: true });
  buildSync({
    stdin: {
      contents:
        'export * from "./lib/backend";export * from "./lib/planning";export * from "./lib/archive-store";',
      resolveDir: process.cwd(),
    },
    platform: "node",
    bundle: true,
    outfile: "work/fault.cjs",
  });
}
const { route, simulate, archived } = createRequire(import.meta.url)(
  "../work/fault.cjs",
);
const dir = child ? process.argv[3] : fs.mkdtempSync("work/drill-");
const file = dir + "/state.db",
  sql = new DatabaseSync(file);
if (!child)
  sql.exec(fs.readFileSync("drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
const db = {
  prepare: (s) => ({
    bind: (...v) => {
      const q = sql.prepare(s);
      return {
        first: async () => q.get(...v),
        run: async () => {
          const result = q.run(...v);
          if (child && s.includes("INTO records"))
            process.kill(process.pid, "SIGKILL");
          return { meta: { changes: result.changes } };
        },
      };
    },
  }),
};
const p = {
  start: 25000,
  monthly: 1750,
  annual: 0.04,
  crash: 0.25,
  at: 30,
  gap: 1,
  extra: 400,
  rent: 85,
  sigma: 0.17,
  seed: 71,
  due: Array(240).fill(0),
};
const post = () =>
  route(
    new Request("https://app.example/api/goals/risk", {
      method: "POST",
      body: JSON.stringify(p),
      headers: {
        "content-type": "application/json",
        origin: "https://app.example",
      },
    }),
    db,
    "fixture",
  );
if (child) {
  await post();
  process.exit(3);
}
const crash = spawnSync(
  process.execPath,
  [fileURLToPath(import.meta.url), "worker", dir],
  { timeout: 20000 },
);
assert.equal(crash.signal, "SIGKILL");
assert.equal(
  sql.prepare("SELECT version FROM records WHERE owner='fixture'").get()
    .version,
  1,
);
for (let i = 1; i < 8; i++) {
  const x = await (await post()).json();
  assert.equal(x.resumed, i * 250);
  assert.equal(x.paths.length, (i + 1) * 250);
  if (i === 7) assert.deepEqual(x.paths, simulate(p, 0, 2000).paths);
}
assert.equal((await (await post()).json()).resumed, 2000);
const sym = new URL("https://app.example/api/market?symbol=MSFT");
const failing = async () => new Response("", { status: 503 });
const good = {
  symbol: "MSFT",
  mode: "public",
  source: "DoltHub · daily archive",
  options: [{ code: "example" }],
  stock: [{ close: 150 }],
  warning: [],
  connected: false,
  fetched: new Date(Date.now() - 86400000).toISOString(),
};
await archived(sym, db, async () => Response.json(good));
const fallback = await (await archived(sym, db, failing)).json();
assert.match(fallback.warning[0], /last complete/);
assert.equal(fallback.options.length, 1);
sym.searchParams.set("mode", "alpaca");
assert.equal((await archived(sym, db, failing)).status, 503);
sym.searchParams.delete("mode");
sql
  .prepare("UPDATE records SET data=? WHERE owner='public-archive'")
  .run(
    JSON.stringify({
      ...good,
      fetched: new Date(Date.now() - 9 * 86400000).toISOString(),
    }),
  );
assert.equal((await archived(sym, db, failing)).status, 503);
sql.close();
fs.rmSync(dir, { recursive: true });
console.log(
  "Worker killed after commit, resumed at 250, all 2000 paths match. Stale archive, expiry and feed separation passed.",
);
