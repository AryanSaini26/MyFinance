import assert from "node:assert/strict";
import { apply, blank, portfolio } from "../public/myfinance/ledger.mjs";
import { pace } from "../public/myfinance/plans.mjs";
import { example as calendar } from "../public/myfinance/cashflow.mjs";
import {
  breakdown,
  parseMonth,
  monthRows,
  reviewTrades,
  orderRows,
  reflected,
} from "../public/myfinance/review.mjs";

const month = "2028-02";
const plan = {
  income: 450000,
  goal: 90000,
  limits: [160000, 48000, 11000, 12000, 16000, 13000],
  expenses: [],
  bills: [],
};
const csv = (m) =>
  monthRows(month, m)
    .map((x) => x.join(","))
    .join("\r\n");
const example = csv(plan);
const row = (amount, kind = 2) => ({
  day: "2028-02-29",
  kind,
  amount,
  id: crypto.randomUUID(),
});
for (const text of [
  example + ",",
  example.replace("4500.00", "0.001"),
  example.replace("limit,Bills", "limit,Other"),
  example.replace("income", "invalid"),
  example.replace("4500.00", "1e4"),
  example + "\n2028-01,expense,Bills,2028-01-30,30",
  example + "\n2028-02,reserved,Bills,2028-02-30,30",
  example + "\n2028-02,expense,=1+1,2028-02-28,1.25",
  example + "\n".repeat(33000),
])
  assert.throws(() => parseMonth(text));
const large = {
  ...plan,
  expenses: Array.from({ length: 300 }, (_, i) => row(1 + i, i % 6)),
  bills: Array.from({ length: 60 }, (_, i) => row(2000 + i, i % 6)),
};
assert.throws(() =>
  parseMonth(csv({ ...large, expenses: large.expenses.concat(row(10)) })),
);
const { data, preview } = parseMonth("\uFEFF" + csv(large));
assert.equal(csv(preview), csv(large));
assert.equal(
  new Set([...preview.bills, ...preview.expenses].map((r) => r.id)).size,
  360,
);
assert.throws(() => apply({ months: { [month]: plan }, fills: [] }, data));
// After a lost response the read-back IDs differ from the local preview.
// Repeated purchases, a single changed cent and the calendar all matter.
const restore = parseMonth(csv({
  ...plan,
  expenses: [row(250), row(250)],
  bills: [row(600)],
  flow: { ...calendar, payday: month + "-10" },
})).data;
const restored = apply(blank(), restore);
assert.ok(reflected(restored, restore));
assert.ok(!reflected(blank(), restore));
assert.ok(!reflected(restored, { ...restore, flow: null }));
for (const change of [
  (m) => m.expenses.pop(),
  (m) => m.expenses[1].amount++,
  (m) => m.bills[0].kind++,
  (m) => m.limits[0]++,
  (m) => m.flow.opening--,
  (m) => m.flow.every = 7,
]) {
  const different = structuredClone(restored);
  change(different.months[month]);
  assert.ok(!reflected(different, restore));
}
for (let i = 1; i <= 1000; i++) {
  const p = {
    ...plan,
    expenses: [row(i * 79, i % 6)],
    bills: [row(i * 307, (i + 1) % 6)],
  };
  const bill = p.bills[0];
  const s = { months: { [month]: p }, fills: [] };
  const after = apply(s, { type: "pay", id: bill.id, month });
  assert.deepEqual(
    pace(after.months[month], month, bill.day).available,
    pace(p, month, bill.day).available,
  );
  assert.deepEqual(
    breakdown(after.months[month]).map((c) => c.left),
    breakdown(p).map((c) => c.left),
  );
  assert.equal(csv(parseMonth(csv(p)).preview), csv(p));
}
const now = Date.UTC(2028, 1, 29);
const fills = [
  {
    side: "buy",
    symbol: "BTC",
    units: 1e6,
    px: 100e6,
    at: now - 32 * 86400000,
  },
  { side: "buy", symbol: "ETH", units: 1e6, px: 55e6, at: now - 1000 },
  { side: "sell", symbol: "BTC", units: 500000, px: 110e6, at: now },
];
const rows = portfolio(fills).rows;
const orders = [
  {
    created: now,
    expires: now + 86400000,
    symbol: "BTC",
    side: "sell",
    kind: "stop",
    stop: 1e6,
    units: 1e6,
    status: "cancelled",
    source: "Kraken",
    id: crypto.randomUUID(),
  },
];
const r = reviewTrades(rows, orders, "BTC", 7, now);
assert.deepEqual(
  [r.pnl, r.fees, r.sells, r.wins, r.fills.length],
  [494, 3, 1, 1, 1],
);
assert.equal(orderRows(r.placed)[1][8], "cancelled");
assert.equal(reviewTrades(rows, orders, "ETH", 7, now).placed.length, 0);
assert.equal(reviewTrades(rows, orders, "", 0, now).fills.length, 3);
assert.equal(reviewTrades([], [], "", 0).sells, 0);
console.log(
  "1,000 monthly round trips and bill settlements, leap days, category commitments, CSV limits, filtered P&L and order exports passed.",
);

export async function checkMonthAPI(req, session) {
  const save = (a, v, status = 200) => req("account", status, session, a, v);
  const bad = structuredClone(data);
  bad.expenses.at(-1)[2] = -90;
  await save(bad, "new", 422);
  assert.deepEqual((await req("account", 200, session)).state, blank());
  const a = await save(data, "new");
  assert.equal(csv(a.state.months[month]), csv(large));
  assert.ok(reflected(a.state, data));
  await save(data, "new", 412);
  await save(data, a.revision, 422);
  const update = {
    type: "amend",
    month,
    target: "expense",
    ...a.state.months[month].expenses[1],
    kind: 4,
    amount: 781,
  };
  const b = await save(update, a.revision);
  assert.ok(reflected(b.state, update));
  assert.equal(b.state.months[month].expenses.length, 300);
  await save({ ...update, day: "2027-02-28" }, b.revision, 422);
  await save({ ...update, target: "bill" }, b.revision, 422);
  await save({ ...update, amount: 800 }, a.revision, 412);
  const c = await save(
    { ...update, id: b.state.months[month].bills[0].id, target: "bill" },
    b.revision,
  );
  assert.equal(c.state.months[month].bills[0].amount, 781);
  const d = await save(
    { type: "unbill", id: c.state.months[month].bills[1].id, month },
    c.revision,
  );
  const hold = { ...row(222), month, type: "bill" };
  const e = await save(hold, d.revision);
  assert.equal((await save(hold, d.revision)).revision, e.revision);
  await save({ ...hold, amount: 223 }, d.revision, 412);
  assert.equal(e.state.months[month].bills.length, 60);
  console.log(
    "Atomic 360-item import, conflict rejection, edits and identical bill retries passed with SQLite.",
  );
}
