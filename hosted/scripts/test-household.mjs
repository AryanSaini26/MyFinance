import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
fs.mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      'export * from "./lib/household";export * from "./lib/close";export {timeline,calendarDiff} from "./lib/timeline";',
  },
  platform: "node",
  bundle: true,
  outfile: "work/household.cjs",
});
const {
  replay,
  defaults,
  planFor,
  stress,
  payDay,
  reconcileCalendar,
  openingAudit,
  performance,
  performanceStatement,
  timeline,
  calendarDiff,
} = createRequire(import.meta.url)("../work/household.cjs");
const steps = Array.from({ length: 6 }, (_, i) => replay(i));
assert.throws(() => replay(6));
assert.deepEqual(
  steps.map((h) => h.cleared),
  [true, true, false, false, true, true],
);
assert.deepEqual(
  steps.map((h) => h.checks[0].expected),
  ["3700.00", "4892.00", "6499.00", "5979.00", "5964.00", "5964.00"],
);
assert.deepEqual(
  steps.map((h) => h.history.at(-1).net),
  ["2300.00", "2292.00", "2707.00", "2187.00", "2172.00", "2172.00"],
);
assert.deepEqual(
  steps.map((h) => h.window.net),
  ["2300.00", "2296.00", "2296.00", "2296.00", "2254.67", "2254.67"],
);
const h = steps[4];
assert.equal(h.worth, "36064.00");
assert.equal(h.cashPath.length, 90);
assert.equal(h.low.cash, 650);
assert.equal(h.cashPath.at(-1).cash, 5964);
assert.deepEqual(
  h.goals.map((g) => g.saved),
  ["2000.00", "500.00"],
);
assert.equal(h.book.rows.filter((r) => r.paired).length, 12);
assert.equal(h.book.rows.length, 42);
assert.equal(steps[2].book.rows.filter((r) => r.pending).length, 1);
assert.equal(steps[3].book.rows.filter((r) => r.pending).length, 0);
assert.equal(h.schedule.filter((r) => r.status === "Review").length, 4);
assert.equal(h.schedule.filter((r) => r.status === "Matched").length, 26);
assert.equal(h.portfolio.gain, "800.00");
assert.equal(h.portfolio.flow, "1800.00");
const stable = (b) =>
  b.rows
    .map(({ id, day, account, amount, memo, pending, paired }) => [
      id,
      day,
      account,
      amount,
      memo,
      pending,
      !!paired,
    ])
    .sort();
assert.deepEqual(stable(h.book), stable(steps[5].book));
assert.deepEqual(h.window, steps[5].window);
assert.equal(
  performance("100", [
    { day: "2027-01-01", value: "200", flow: "100" },
    { day: "2027-02-05", value: "175", flow: "-25" },
  ]).returnPct,
  0,
);
assert.throws(() =>
  performance("100", [{ day: "2027-02-29", value: "100", flow: "0" }]),
);
assert.throws(() =>
  performance("100", [h.portfolio.path[1], h.portfolio.path[0]]),
);
assert.equal(payDay("2027-03-21", ["2027-03-19"]), "2027-03-18");
const account = {
  name: "Chequing",
  asOf: "2027-04-01",
  balance: "5964",
  buffer: "1000",
};
const cal = { start: account.asOf, days: 30, accounts: [account], events: [] };
const b = { ...h.book, checks: h.checks };
assert.equal(openingAudit(cal, b)[0].state, "Verified");
account.balance = "5964.01";
assert.equal(openingAudit(cal, b)[0].state, "Mismatch");
assert.equal(
  openingAudit(cal, { ...h.book, checks: [] })[0].state,
  "Unverified",
);
const e = {
  date: cal.start,
  name: "Rent",
  amount: "-1900",
  every: "Once",
  from: 0,
  to: null,
  delay: 0,
};
const row = {
  uid: "unique",
  day: e.date,
  account: account.name,
  memo: e.name,
  amount: e.amount,
  pending: false,
};
const match = (events, rows) =>
  reconcileCalendar({ ...cal, events }, { ...b, rows }, e.date);
assert.equal(match([e], [row])[0].status, "Matched");
assert.equal(match([e], [{ ...row, pending: true }])[0].status, "Missing");
assert.equal(match([e], [{ ...row, memo: "Rent Online" }])[0].status, "Review");
assert.ok(match([e, e], [row]).every((x) => x.status === "Review" && !x.row));
assert.equal(match([e], [row, { ...row, uid: "another" }])[0].choices, 2);
assert.equal(stress(h, defaults).extra, "45.07");
for (const step of steps) {
  const r = planFor(step, defaults).r;
  for (let i = 0; i < 8; i++) {
    const result = stress(step, {
      ...defaults,
      loss: !!(i & 1),
      move: !!(i & 2),
      gap: !!(i & 4),
    });
    assert.ok(result.previousFails);
    assert.equal(result.base.end, r.projected);
    if (!i) {
      assert.deepEqual(result.hit, result.base);
      assert.equal(result.extra, r.gap);
    } else assert.ok(Number(result.extra) >= Number(r.gap));
  }
}
console.log(
  "Fictional household passed 6 updates, 48 stress paths, statement holds, allocation, attribution and ambiguous matches",
);
const payCal = {
  start: "2026-12-31",
  days: 30,
  accounts: [{ name: "Cash", asOf: "2026-12-31", balance: "0", buffer: "0" }],
  events: [
    {
      ...e,
      name: "Pay",
      date: "2027-01-31",
      amount: "1300",
      every: "Monthly",
      earlyPay: true,
    },
  ],
};
assert.equal(timeline(payCal).logs[0].day, "2027-01-29");
const moved = { ...payCal, closures: ["2027-01-29"], days: 90 };
assert.deepEqual(
  timeline(moved).logs.map((x) => x.day),
  ["2027-01-28", "2027-02-26"],
);
assert.ok(
  calendarDiff(payCal, moved).some((row) =>
    row.join(" ").includes("2027-01-29"),
  ),
);
assert.equal(
  timeline({ ...payCal, events: [{ ...payCal.events[0], earlyPay: false }] })
    .logs.length,
  0,
);
assert.throws(() =>
  timeline({ ...payCal, events: [{ ...payCal.events[0], amount: "-99" }] }),
);
assert.equal(
  timeline({
    ...payCal,
    start: "2027-01-30",
    accounts: [{ ...payCal.accounts[0], asOf: "2027-01-30" }],
  }).logs.length,
  1,
);
const series = performanceStatement(
  "1000",
  "2027-01-31,1200,100\r\n2027-02-28,1030,-50",
);
assert.equal(series.gain, "-20.00");
assert.equal(series.flow, "50.00");
assert.equal(series.returnPct.toFixed(2), "-1.00");
for (const bad of [
  "",
  "2027-01-01,1200,100,2",
  "2027-01-01,-1,0",
  "2027-01-01,100,200",
  "2027-01-01,0,0\n2027-01-02,2,1",
  "2027-01-01,12,abc",
])
  assert.throws(() => performanceStatement("100", bad));
console.log(
  "Payday shifts across month boundaries and external flow CSV checks passed",
);
