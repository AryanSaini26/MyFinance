// Offline release contracts. No persistent fixtures, user records or external calls.
import assert from "node:assert/strict";
import { backup, DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apply, blank, portfolio, quote } from "../public/myfinance/ledger.mjs";
import { pinned, match, skipReason } from "../public/myfinance/orders.mjs";
import { example, project, weeklyLimit } from "../public/myfinance/cashflow.mjs";
import {
  performanceData,
  keyOf,
  historyMap,
  needed,
} from "../public/myfinance/returns.mjs";
import {
  monthRows,
  parseMonth,
  reflected,
} from "../public/myfinance/review.mjs";
import { sweep, watchStatus } from "../worker/watch.js";
import { marketRoute } from "../worker/chart-edge.js";

const uuid = () => crypto.randomUUID();
const at = Date.UTC(2027, 0, 1, 12),
  minute = 60000;
const q = (ts = at, size = 1, source = "Hyperliquid") =>
  quote("BTC", source, ts, 99, 100, size, size);
const order = (units = 1e6, limit = 100e6) => ({
  type: "submit",
  id: uuid(),
  symbol: "BTC",
  source: "Hyperliquid",
  side: "buy",
  kind: "limit",
  limit,
  units,
  stop: 0,
  thesis: "Entry idea",
});
const trade = (side = "buy", source = "Hyperliquid") => ({
  ...order(),
  side,
  type: "trade",
  reference: side === "buy" ? 100e6 : 99e6,
  source,
});
const place = (s = blank(), o = order()) => apply(s, o, q(), at);
const acct = place(place());
const once = match(acct, q(), at);
assert.equal(once.fills.length, 1);
assert.equal(once.fills[0].thesis, "Entry idea");
for (let i = 0; i < 10; i++)
  assert.equal(match(once, q(), at + i * 1000), once);
assert.match(skipReason(once.orders[1], q(), once.fills, at), /size/);
assert.equal(match(once, q(at + 1), at + 1).fills.length, 2);
assert.throws(() => apply(once, trade(), q(), at), /available/);
const fast = place(blank(), trade());
assert.equal(match(place(fast), q(), at).fills.length, 1);
assert.equal(pinned(fast, "BTC"), "Hyperliquid");
assert.throws(
  () => apply(fast, trade("sell", "Kraken"), q(at, 1, "Kraken"), at),
  /Hyperliquid/,
);
const sold = place(fast, trade("sell"));
assert.equal(pinned(sold, "BTC"), undefined);
assert.equal(
  apply(sold, trade("buy", "Kraken"), q(at + 1, 1, "Kraken"), at + 1).fills
    .length,
  3,
);
assert.throws(() => place(blank(), { ...trade(), thesis: "a".repeat(161) }));
const note = { type: "note", id: fast.fills[0].id, note: "Review sizing" };
const saved = apply(fast, note);
assert.ok(reflected(saved, note));
assert.deepEqual(portfolio(saved.fills).cash, portfolio(fast.fills).cash);
assert.equal(saved.fills[0].thesis, fast.fills[0].thesis);
assert.throws(() => apply(fast, { ...note, id: uuid() }));
const small = match(place(place(blank(), order(2e6)), order(500000)), q(), at);
assert.deepEqual(
  small.orders.map((o) => o.status),
  ["waiting", "filled"],
);

// Do not use a failed quote or a different instrument to complete a valuation.
const latest = quote("BTC", "Hyperliquid", at + 1000, 90, 91, 2, 2);
const key = keyOf(latest);
const prices = new Map([[key, latest]]);
const result = performanceData(fast.fills, "1D", new Map(), prices, at + 1001);
assert.deepEqual(
  [result.net, result.realized, result.unrealized, result.fees, result.equity],
  [-1005, 0, -1005, 5, 998995],
);
assert.ok(result.benchmark < -0.1 && result.drawdown < 0);
for (const [book, now] of [
  [latest, at + 40000],
  [{ ...latest, source: "Kraken" }, at + 2000],
]) {
  const partial = performanceData(
    fast.fills,
    "1D",
    new Map(),
    new Map([[key, book]]),
    now,
  );
  assert.equal(partial.net, null);
  assert.equal(partial.drawdown, null);
}
assert.equal(
  performanceData(sold.fills, "1D", new Map(), new Map(), at + 1).net,
  -110,
);
const old = { ...fast.fills[0], at: at - 2 * 86400000 };
const raw = {
  source: "Hyperliquid",
  points: Array.from({ length: 96 }, (_, i) => [
    at - (95 - i) * 900000,
    100 + i,
  ]),
};
const series = historyMap(raw, "Hyperliquid", "1D", at);
assert.equal(historyMap(raw, "Kraken", "1D", at), null);
assert.equal(historyMap(raw, "Hyperliquid", "1D", at + 900000), null);
const ranged = performanceData(
  [old],
  "1D",
  new Map([[key, series]]),
  prices,
  at + 1000,
);
assert.ok(ranged.complete);
assert.equal(ranged.points.length, 97);
assert.equal(ranged.points[0].value, 999995);
assert.equal(needed([old], "1D", at).length, 1);
series.delete(at - 900000);
assert.equal(
  performanceData([old], "1D", new Map([[key, series]]), prices, at + 1000)
    .drawdown,
  null,
);
const second = { ...fast.fills[0], symbol: "ETH", id: uuid() };
assert.equal(
  performanceData([fast.fills[0], second], "1D", new Map(), prices, at + 2000)
    .net,
  null,
);

// Check the forecast invariant over leap days, DST changes and month ends.
const month = "2027-05";
assert.equal(project(month, example).low.balance, 13000);
assert.equal(project(month, example, {}, 30, 7).low.balance, -1500);
for (const [m, days] of [
  ["2028-02", 29],
  ["2027-03", 31],
  ["2027-04", 30],
  ["2027-11", 30],
]) {
  for (const every of [0, 7, 14, 30])
    for (const length of [30, 60, 90])
      for (let delay = 0; delay <= 7; delay++) {
        const sample = {
          ...example,
          every,
          payday: m + "-01",
          rentDay: 31,
          transfer: 20000,
          saveDay: 31,
          target: 30000,
        };
        const out = project(m, sample, {}, length, delay, 1999);
        assert.equal(
          out.events.find((e) => e.label === "Rent")?.date,
          length >= days ? m + "-" + days : undefined,
        );
        assert.equal(out.balance, sample.opening + out.income - out.out);
        assert.equal(out.days.length, length);
        assert.equal(out.days.at(-1).balance, out.balance);
        assert.equal(
          out.low.balance,
          Math.min(sample.opening, ...out.events.map((e) => e.balance)),
        );
      }
}
const plan = {
  type: "plan",
  month,
  income: 350000,
  goal: 60000,
  limits: [0, 0, 0, 0, 0, 0],
};
const schedule = {
  type: "schedule",
  month,
  flow: { ...example, opening: -301 },
};
const active = apply(apply(blank(), plan), schedule);
assert.ok(reflected(active, schedule));
assert.throws(() =>
  apply(active, { ...schedule, flow: { ...example, every: 3 } }),
);
assert.throws(() =>
  apply(active, { ...schedule, flow: { ...example, payday: "2027-02-30" } }),
);
const restore = apply(blank(), {
  ...plan,
  type: "restoreMonth",
  flow: schedule.flow,
  expenses: Array(300).fill([month + "-10", 2, 300]),
  bills: Array(60).fill([month + "-11", 3, 550]),
});
const full = restore.months[month];
let paid = restore;
for (const bill of full.bills)
  paid = apply(paid, { type: "pay", month, id: bill.id });
assert.equal(paid.months[month].expenses.length, 360);
const csv = (m) =>
  monthRows(month, m)
    .map((row) => row.join(","))
    .join("\n");
const reimport = parseMonth(csv(paid.months[month]));
assert.equal(csv(reimport.preview), csv(paid.months[month]));
assert.deepEqual(reimport.preview.flow, active.months[month].flow);
assert.throws(() =>
  apply(paid, {
    ...plan,
    type: "bill",
    id: uuid(),
    day: month + "-01",
    amount: 1,
    kind: 0,
  }),
);
const pay = { type: "pay", month, id: full.bills[0].id, paidOn: "2027-06-03" };
assert.throws(() => apply(restore, pay));
const moved = apply(apply(restore, { ...plan, month: "2027-06" }), pay);
assert.ok(reflected(moved, pay));
assert.equal(moved.months[month].bills.length, 59);
assert.equal(moved.months["2027-06"].expenses[0].day, pay.paidOn);
assert.throws(() => apply(moved, pay));

function dbFixture(path = ":memory:") {
  const db = new DatabaseSync(path);
  for (const f of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync("drizzle/" + f, "utf8"));
  const env = {
    DB: {
      prepare: (sql) => ({
        bind: (...params) => ({
          first: () => db.prepare(sql).get(...params),
          all: () => ({ results: db.prepare(sql).all(...params) }),
          run: () => db.prepare(sql).run(...params),
        }),
      }),
      batch: (items) => {
        db.exec("BEGIN");
        try {
          const results = items.map((x) => x.run());
          db.exec("COMMIT");
          return results;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
  };
  return { db, env };
}
const insert = (db, id, s, ts) =>
  db
    .prepare("INSERT INTO practice_accounts VALUES(?,?,?,?)")
    .run(id, uuid(), JSON.stringify(s), ts);
const getAll = (db) =>
  db.prepare("SELECT * FROM practice_accounts ORDER BY owner").all();
// Exercise SQLite's backup API while writes are in the WAL. Use only a
// generated directory, fictional records and the checked-in practice schema.
{
  const dir = mkdtempSync(join(tmpdir(), "practice-recovery-"));
  const handles = new Set();
  const track = db => { handles.add(db); return db; };
  try {
    const live = track(dbFixture(join(dir, "live.sqlite")).db);
    live.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0");
    insert(live, "a", { ...saved, months: active.months }, 0);
    insert(live, "b", { ...acct, months: moved.months }, at);
    live.prepare("INSERT INTO practice_watch(id,lease,beat) VALUES(1,0,?)").run(at);
    const expected = getAll(live);
    const file = join(dir, "backup.sqlite");
    await backup(live, file);
    live.exec("UPDATE practice_accounts SET revision='after-backup' WHERE owner='a'");
    assert.notDeepEqual(getAll(live), expected);
    live.close();
    const copy = track(new DatabaseSync(file, { readOnly: true }));
    for (const n of [1, 2]) {
      const destination = join(dir, "restore-" + n + ".sqlite");
      await backup(copy, destination);
      const restored = track(new DatabaseSync(destination));
      assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(), []);
      assert.deepEqual(getAll(restored), expected);
      assert.equal(restored.prepare("SELECT beat FROM practice_watch").get().beat, at);
      assert.deepEqual(
        getAll(restored).map(r => portfolio(JSON.parse(r.state).fills)),
        expected.map(r => portfolio(JSON.parse(r.state).fills)),
      );
      restored.exec("DELETE FROM practice_accounts WHERE owner='b'");
      assert.deepEqual(getAll(copy), expected);
    }
    console.log("SQLite WAL backup restored twice with both owners and queue state intact.");
  } finally {
    for (const db of handles) if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
// Repeat a disposable restore into an isolated store. Verify not just counts,
// but account ownership, order IDs, notes, calendar, cash and holdings.
{
  const src = dbFixture(),
    dst = dbFixture();
  insert(src.db, "a", { ...saved, months: active.months }, 0);
  insert(src.db, "b", { ...acct, months: moved.months }, at);
  const snapshot = JSON.stringify(getAll(src.db));
  for (let pass = 0; pass < 2; pass++) {
    dst.db.exec("BEGIN; DELETE FROM practice_accounts;");
    for (const r of JSON.parse(snapshot))
      dst.db
        .prepare("INSERT INTO practice_accounts VALUES(?,?,?,?)")
        .run(r.owner, r.revision, r.state, r.next_check);
    dst.db.exec("COMMIT");
    assert.deepEqual(getAll(dst.db), getAll(src.db));
    assert.deepEqual(
      getAll(dst.db).map((r) => portfolio(JSON.parse(r.state).fills)),
      getAll(src.db).map((r) => portfolio(JSON.parse(r.state).fills)),
    );
  }
  await Promise.all([
    sweep(
      dst.env,
      () => q(at),
      () => at,
    ),
    sweep(
      dst.env,
      () => q(at),
      () => at,
    ),
  ]);
  const snapshot2 = JSON.parse(getAll(dst.db)[1].state);
  assert.equal(snapshot2.fills.length, 1);
  assert.equal(match(snapshot2, q(at), at + 5000).fills.length, 1);
  src.db.close();
  dst.db.close();
}
for (const period of [1, 5, 10]) {
  const { db, env } = dbFixture();
  for (let i = 0; i < 100; i++)
    insert(db, "owner" + i, place(blank(), order(1000000, 98e6)), at);
  let seen = new Map(),
    calls = 0,
    checked = 0;
  for (let tick = 1; tick <= 5 && seen.size < 100; tick++) {
    const t = at + tick * period * minute;
    const stats = await sweep(
      env,
      () => {
        calls++;
        return q(t);
      },
      () => t,
    );
    checked += stats.checked;
    const lag = await watchStatus(env);
    assert.ok(stats.checked <= 100 && stats.quotes === 1);
    assert.equal(lag.incident, 0);
    for (const r of getAll(db))
      if (r.next_check > at && !seen.has(r.owner))
        seen.set(r.owner, tick * period);
  }
  const waits = [...seen.values()].sort((a, b) => a - b);
  assert.equal(seen.size, 100);
  assert.ok(
    period === 1
      ? waits[94] <= 5 && waits.at(-1) <= 10
      : waits.at(-1) <= period,
  );
  console.log("100 due accounts", {
    period,
    p95: waits[94],
    last: waits.at(-1),
    calls,
    checked,
  });
  db.close();
}
{
  const { db, env } = dbFixture();
  for (let i = 0; i < 8; i++) insert(db, "race" + i, place(), at);
  await sweep(
    env,
    () => {
      db.prepare(
        "UPDATE practice_accounts SET revision='cancel',state=?,next_check=0 WHERE owner='race4'",
      ).run(JSON.stringify(blank()));
      return q();
    },
    () => at,
  );
  assert.deepEqual(
    getAll(db).map((r) => JSON.parse(r.state).fills.length),
    [1, 1, 1, 1, 0, 1, 1, 1],
  );
  db.close();
}

// A late response from before the close must not overwrite the new series.
const time = Date.now,
  fetch0 = globalThis.fetch;
try {
  let t = at;
  Date.now = () => t;
  for (const [period, step, n] of [
    ["1D", 900000, 96],
    ["1W", 3600000, 168],
    ["1M", 14400000, 180],
  ]) {
    let release,
      count = 0;
    globalThis.fetch = async (_url, init) => {
      count++;
      const { req } = JSON.parse(init.body);
      if (count === 1) await new Promise((r) => (release = r));
      return Response.json(
        Array.from({ length: n }, (_, i) => ({
          s: req.coin,
          i: req.interval,
          t: req.startTime + i * step,
          c: "100",
        })),
      );
    };
    const path = "SOL/" + period;
    const request = new Request("https://example.org/api/markets/" + path);
    t = at - 2000;
    const pending = marketRoute(request, path);
    t = at;
    const live = await marketRoute(request, path);
    release();
    for (const r of [live, await pending, await marketRoute(request, path)]) {
      assert.equal(r.status, 200);
      assert.equal((await r.json()).points.at(-1)[0], at);
    }
    assert.equal(count, 2);
  }
} finally {
  Date.now = time;
  globalThis.fetch = fetch0;
}
console.log(
  "Outlook passed: liquidity, venue, marks, benchmarks, 384 calendars, bill settlement, restore, sweep contention, cancellation, concurrent closes.",
);

// Verify the prefix bound against an independent exhaustive cents search.
// Include an opening deficit, expenses before the first weekly debit and
// a deposit that hides a negative intraday balance by close.
{
  const run = (weekly, delay = 7) => project("2027-05", { ...example, weekly }, {}, 30, delay);
  assert.equal(weeklyLimit(run(14500), 14500), 14000);
  assert.equal(run(14000).low.balance, 0);
  assert.equal(run(14001).low.balance, -3);
  assert.equal(weeklyLimit(run(14500, 0), 14500), 14500);
  assert.equal(weeklyLimit(run(14500), 14500, 10000), 10666);
  assert.equal(run(10666).low.balance, 10002);
  assert.equal(run(10667).low.balance, 9999);
  assert.equal(weeklyLimit(run(14500), 14500, 42000), 0);
  assert.equal(weeklyLimit(run(0), 0, 42000), 0);
  assert.equal(weeklyLimit(run(0), 0, 42001), null);
  for (const bad of [-1, 0.5, NaN, 1e9 + 1])
    assert.throws(() => weeklyLimit(run(14500), 14500, bad), RangeError);
  for (const horizon of [30, 60, 90]) {
    for (let i = 0; i <= 16; i++) {
      const trial = weekly => project("2027-05", {
        ...example, weekly, opening: i * 7 - 1, pay: 15, payday: "2027-05-08",
        rentDay: i % 2 ? 1 : 8, rent: 15, moving: 9,
      }, {}, horizon, i % 3, i, "2027-05-03");
      for (const buffer of [0, 1, 9, 20]) {
        let safe = null;
        for (let cents = 12; cents >= 0; cents--) {
          if (trial(cents).low.balance >= buffer) { safe = cents; break; }
        }
        assert.equal(weeklyLimit(trial(12), 12, buffer), safe);
      }
    }
  }
}
console.log("Weekly limits matched all 204 exhaustive buffer checks.");
