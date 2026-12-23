import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import fs from "node:fs";
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
fs.mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/revisions";export * from "./lib/backend";export * from "./lib/statement";export * from "./lib/sources";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  outfile: "work/check.cjs",
});
const { route, sampleStatement, feed } = createRequire(import.meta.url)(
  "../work/check.cjs",
);
const sql = new DatabaseSync(":memory:");
sql.exec(fs.readFileSync("drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
const db = {
  prepare: (s) => ({
    bind: (...xs) => {
      const q = sql.prepare(s);
      return {
        first: () => q.get(...xs),
        all: () => ({ results: q.all(...xs) }),
        run: () => ({ meta: q.run(...xs) }),
      };
    },
  }),
  batch: (a) => a.map((q) => q.run()),
};
const root = "https://myfinance.test";
let count = 0;
async function call(
  path,
  method = "GET",
  body,
  code = 200,
  user = "owner",
  origin = root,
) {
  const req = new Request(root + "/api/" + path, {
    method,
    body: JSON.stringify(body),
    headers: { origin, "Content-Type": "application/json" },
  });
  const response = await route(req, db, user);
  const result = await response.json();
  assert.equal(
    response.status,
    code,
    path + " unexpected response " + JSON.stringify(result).slice(0, 130),
  );
  count++;
  return result;
}
const goals = await call("goals");
const draft = {
  schema: 1,
  name: "Trial",
  observations: [
    { month: "2026-12", income: "6000.00", expenses: "3500.00", count: 2 },
  ],
  parent: 0,
  request: crypto.randomUUID(),
  plan: {
    currency: "CAD",
    start: "2027-01",
    years: 18,
    returnBps: 500,
    inflationBps: 0,
    invested: "25000",
    target: "1000000",
    cost: "0",
    costMonth: 12,
    takeHome: "6000",
    expenses: "3500",
    includeGoals: true,
  },
  goals,
};
await call("goals/versions", "POST", draft, 401, null);
await call(
  "goals/versions",
  "POST",
  draft,
  403,
  "owner",
  "https://bad.invalid",
);
await call("goals/versions", "POST", draft);
await call("goals/versions", "POST", draft);
await call("goals/versions", "POST", { ...draft, name: "New" }, 409);
await call(
  "goals/versions",
  "POST",
  { ...draft, request: crypto.randomUUID() },
  409,
);
assert.deepEqual(
  (await call("goals/versions"))[0].payload.observations,
  draft.observations,
);
assert.equal((await call("goals/versions"))[0].result.takeHome, "6441.90");
assert.equal(
  (await call("goals/versions", "GET", undefined, 200, "other")).length,
  0,
);
await call(
  "goals/versions",
  "PATCH",
  { revision: 1, archived: true },
  404,
  "other",
);
await call("goals/versions", "PATCH", { revision: 1, archived: true });
assert.equal((await call("goals/versions"))[0].archived, true);
const sheet = {
  text: sampleStatement,
  rules: "",
  limits: "",
  roll: true,
  version: 0,
};
await call("sheet", "POST", sheet);
await call("sheet", "POST", sheet, 409);
await call("sheet", "POST", { ...sheet, version: 1 });
assert.equal((await call("sheet")).version, 2);
assert.equal((await call("sheet", "GET", undefined, 200, "other")).version, 0);
assert.equal((await call("transactions")).length, 22);
// Two clients save the same base revision. Only the winner can retry.
const write = { ...sheet, request: crypto.randomUUID(), version: 2 };
const otherWrite = {
  ...write,
  request: crypto.randomUUID(),
  limits: "Dining,25",
};
const race = await Promise.all(
  [write, otherWrite].map((body) =>
    route(
      new Request(root + "/api/sheet", {
        method: "POST",
        headers: { origin: root, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      db,
      "owner",
    ),
  ),
);
assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
const winner = race[0].ok ? write : otherWrite;
for (let i = 0; i < 20; i++)
  assert.equal((await call("sheet", "POST", winner)).version, 3);
await call("sheet", "POST", { ...winner, roll: false }, 409);
await call("sheet", "POST", { ...winner, version: 3, text: "bad" }, 400);
await call("sheet", "DELETE", undefined, 428);
await call("sheet?version=2", "DELETE", undefined, 409);
await call("sheet?version=3", "DELETE", undefined, 409, "other");
assert.equal((await call("sheet")).version, 3);
for (let i = 0; i < 2; i++)
  assert.equal((await call("sheet?version=3", "DELETE")).version, 4);
assert.deepEqual(await call("sheet"), { deleted: true, version: 4 });
assert.deepEqual(await call("transactions"), []);
assert.equal((await call("storage")).records.length, 0);
assert.equal(
  sql
    .prepare("SELECT data FROM records WHERE kind='sheet' AND owner='owner'")
    .get().data,
  '{"deleted":true}',
);
await call("sheet", "POST", winner, 409);
await call("sheet", "POST", sheet, 409);
assert.equal(
  (await call("sheet", "POST", { ...sheet, version: 4 })).version,
  5,
);
await call("sheet?version=3", "DELETE", undefined, 409);
assert.equal((await call("sheet")).version, 5);
console.log(
  "Worksheet race, 20 retries, divergent drafts, conditional deletion and recreation passed",
);
const p = {
  start: 10000,
  monthly: 2500,
  rent: 100,
  extra: 0,
  gap: 2,
  annual: 0.05,
  sigma: 0.2,
  at: 10,
  crash: 0.3,
  due: Array(216).fill(0),
  seed: 234,
};
for (let n = 1; n <= 8; n++)
  assert.equal((await call("goals/risk", "POST", p)).paths.length, n * 250);
assert.equal((await call("goals/risk", "POST", p)).resumed, 2000);
assert.equal((await call("goals/risk", "POST", { ...p, seed: 10 })).resumed, 0);
await call("storage", "DELETE", undefined, 200, "other");
assert.equal((await call("storage")).records.length, 2);
await call("storage", "DELETE");
assert.equal((await call("storage")).records.length, 0);
assert.equal((await call("goals/versions")).length, 0);
global.fetch = async (url) =>
  url.includes("frankfurter")
    ? Response.json([
        { date: "2026-12-01", rate: 1.375, base: "USD", quote: "CAD" },
      ])
    : new Response("outage", { status: 503 });
assert.equal((await feed()).data[0].source, "Frankfurter");
console.log(count, "route calls verified on SQLite, fallback feed passed");
const { explain, snapshot, monthlyMean } = createRequire(import.meta.url)(
  "../work/check.cjs",
);
const old = snapshot(draft);
const months = [
  { month: "2026-12", count: 3, income: "6200", expenses: "3700" },
  { month: "2027-01", count: 1, income: "6200", expenses: "3800.01" },
];
assert.equal(monthlyMean(months, "expenses"), 375001n);
const differences = explain(
  old,
  { ...draft.plan, expenses: "3600" },
  goals,
  months,
);
assert.equal(differences.spending, 25001n);
assert.equal(differences.rest, -15001n);
assert.equal(differences.total, 10000n);
assert.equal(differences.months.length, 2);
for (const change of [100, 71000, 300000]) {
  const out = explain(
    { ...old, result: { ...old.result, takeHome: "6400.00" } },
    { ...draft.plan, target: String(change) },
    [],
    months,
  );
  assert.equal(out.total, out.policy + out.goals + out.spending + out.rest);
}
console.log(
  "Monthly history reconciliation, added months and residuals passed",
);

buildSync({
  entryPoints: ["lib/market.ts"],
  bundle: true,
  platform: "node",
  outfile: "work/risk-report.cjs",
});
{
  const { replay, fixture } = createRequire(import.meta.url)(
    "../work/risk-report.cjs",
  );
  const hold = (closes, cash = 100) =>
    replay(
      closes.map((close, i) => ({ day: "D" + i, open: 100, close })),
      "Hold",
      1,
      2,
      cash,
      0,
      0,
    );
  const a = hold([100, 100, 80, 70, 100, 125, 110]);
  assert.deepEqual(a.worst, {
    peak: "D1",
    trough: "D3",
    recovery: "D4",
    barsSincePeak: 3,
  });
  assert.equal(a.investedFraction, 1);
  assert.deepEqual(a.exposure, [0, 0, 1, 1, 1, 1, 1]);
  assert.equal(a.declines[3], -a.drawdown);
  assert.deepEqual(hold([100, 100, 80, 100, 140, 70]).worst, {
    peak: "D4",
    trough: "D5",
    recovery: null,
    barsSincePeak: 1,
  });
  assert.equal(hold([100, 100, 120, 130]).worst, null);
  assert.equal(hold([100, 100, 90], 50).investedFraction, 0);
  const data = fixture();
  for (const s of ["Trend", "Momentum", "Reversal", "Hold"]) {
    const run = (bars) => replay(bars, s, 12, 36, 10000, 1, 5);
    const short = run(data.slice(0, 150)),
      full = run(data);
    for (const k of ["values", "exposure", "declines"])
      assert.deepEqual(short[k], full[k].slice(0, 150));
    assert.deepEqual(
      short.trades,
      full.trades.filter((t) => t.day <= data[149].day),
    );
    assert.equal(Math.min(...full.declines), -full.drawdown);
  }
  console.log(
    "Risk paths, recovery dates, uninvested cash and prefix invariance passed",
  );
}
const sim = "practice/fractional";
const q = { s: "BTC/USD", time: 1000, bid: 99_000_000, ask: 100_000_000 };
const fill = { q, buy: true, at: 1000, amount: 10000 };
const save = { version: 0, rows: [fill] };
await call(sim, "GET", undefined, 401, null);
await call(sim, "POST", save, 403, "owner", "https://other.test");
assert.equal((await call(sim, "POST", save)).version, 1);
assert.equal((await call(sim, "POST", save)).version, 1);
assert.equal((await call(sim, "GET", undefined, 200, "second")).version, 0);
assert.equal((await call(sim)).rows.length, 1);
await call(sim, "POST", { version: 1, rows: [fill, fill] }, 400);
await call(
  sim,
  "POST",
  { version: 1, rows: [{ ...fill, token: "not allowed" }] },
  400,
);
await call(
  sim,
  "POST",
  { version: 1, rows: [{ ...fill, amount: 90000000 }] },
  400,
);
await call(sim, "POST", { version: 1, rows: [{ ...fill, at: 9999999 }] }, 400);
await call(sim, "POST", { version: 0, rows: [{ ...fill, amount: 9000 }] }, 409);
await call(sim, "POST", { version: 1, rows: [{ ...fill, amount: 9000 }] }, 409);
await call(sim, "POST", {
  version: 1,
  rows: [fill, { ...fill, buy: false, amount: 0, at: 2000 }],
});
assert.equal((await call(sim)).rows.length, 2);
await call(sim, "POST", { version: 1, rows: [], clear: true }, 409);
await call(sim, "POST", { version: 2, rows: [], clear: true });
assert.deepEqual((await call(sim)).rows, []);
const trade = {
  q,
  buy: true,
  amount: 10050,
  at: 1000,
  depth: [
    [100000000, 50000000],
    [101000000, 100000000],
  ],
};
const orderBook = { version: 0, rows: [trade] };
await call(sim, "POST", orderBook, 200, "depth");
await call(sim, "POST", orderBook, 200, "depth");
assert.deepEqual((await call(sim, "GET", undefined, 200, "depth")).rows, [
  trade,
]);
for (const depth of [
  [],
  trade.depth.slice().reverse(),
  [[100000000, 1]],
  [[100000000, 0]],
  Array(11).fill(trade.depth[0]),
]) {
  await call(
    sim,
    "POST",
    { version: 0, rows: [{ ...trade, depth }] },
    400,
    "reject-depth",
  );
}
assert.deepEqual((await call(sim)).rows, []);
await call("practice/demo0", "POST", {
  version: 0,
  rows: [
    {
      id: "1-17233",
      symbol: "TSLA",
      side: "sell",
      time: 125,
      qty: 2,
      price: 2300,
      fee: 0,
      slippage: 0,
    },
  ],
});
assert.deepEqual((await call("practice/iex0")).rows, []);
console.log(
  "Practice sync passed retries, owner isolation, validation, divergence, reset and book separation.",
);
