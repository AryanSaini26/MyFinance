import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] || ".");
const moduleAt = (file) => import(pathToFileURL(join(root, file)).href);
const { blank, apply, quote } = await moduleAt("public/myfinance/ledger.mjs");
const { sweep } = await moduleAt("worker/watch.js");
const start = Date.UTC(2027, 0, 1, 12);
const minute = 60_000;
const uuid = () => crypto.randomUUID();
const book = (time, size = 1) =>
  quote("BTC", "Hyperliquid", time, 99, 100, 3, size);
const order = (limit = 100, units = 1_000_000) => ({
  type: "submit",
  symbol: "BTC",
  side: "buy",
  id: uuid(),
  source: "Hyperliquid",
  kind: "limit",
  limit: limit * 1_000_000,
  units,
  stop: 0,
});
const simulated = (s, a, t = start) => apply(s, a, book(t), t);

function database() {
  const db = new DatabaseSync(":memory:");
  const path = join(root, "drizzle");
  for (const file of readdirSync(path)
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(join(path, file), "utf8"));
  return db;
}
async function firstLook(n, step) {
  const db = database();
  let clock = start;
  const first = new Map();
  const env = {
    DB: {
      prepare: (sql) => ({
        bind: (...params) => ({
          first: () => db.prepare(sql).get(...params),
          all: () => ({ results: db.prepare(sql).all(...params) }),
          run: () => db.prepare(sql).run(...params),
        }),
      }),
    },
  };
  const add = db.prepare(
    "INSERT INTO practice_accounts(owner,revision,state,next_check) VALUES(?,'r',?,?)",
  );
  for (let i = 1; i <= n; i++)
    add.run(
      "fixture-" + i,
      JSON.stringify(simulated(blank(), order(98))),
      start,
    );
  const scans = Math.ceil(n / 6) + 3;
  let calls = 0;
  // All become due just after a previous tick. No client activity. A valid quote
  // never crosses the $98 limit, so pending orders stay open after each visit.
  for (let i = 1; i <= scans && first.size < n; i++) {
    clock = start + i * step * minute;
    await sweep(
      env,
      async () => {
        calls++;
        return book(clock);
      },
      () => clock,
    );
    for (const row of db
      .prepare("SELECT owner FROM practice_accounts WHERE next_check>?")
      .all(start))
      if (!first.has(row.owner)) first.set(row.owner, i * step);
  }
  db.close();
  if (first.size !== n)
    throw Error("Some accounts never checked within fixture horizon");
  const waits = [...first.values()].sort((a, b) => a - b);
  const pct = (q) => waits[Math.ceil(waits.length * q) - 1];
  return {
    dueAccounts: n,
    invocationIntervalMin: step,
    medianMin: pct(0.5),
    p95Min: pct(0.95),
    lastMin: waits.at(-1),
    checkedBy30Min: waits.filter((x) => x <= 30).length,
    sharedBookCalls: calls,
  };
}

const queue = [];
for (const step of [10, 5, 1]) queue.push(await firstLook(100, step));
console.log(JSON.stringify(queue, null, 2));
