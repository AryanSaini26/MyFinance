import assert from "node:assert/strict";
import {
  bankRows,
  compareFares,
  encodePlan,
  estimate,
  examples,
  monthDates,
  openPlan,
  paperChoices,
  reconcilePlan,
  sampleFare,
} from "../public/myfinance/decision-model.mjs";
import { replay, tape } from "../public/myfinance/replay.mjs";

const commute = sampleFare();
const fare = estimate("transit", commute);
assert.equal(fare.days, 22);
assert.equal(fare.ttc, 7260);
assert.equal(fare.bt, 7810);
assert.equal(fare.best.cost, 15070);
assert.equal(fare.options.find((o) => o.id === "pass").cost - fare.best.cost, 7040);
assert.equal(fare.options.find((o) => o.id === "bank").cost, 17710);
assert.equal(compareFares({ ...commute, out: "T", back: "B" }).ttc, 7260);
assert.equal(compareFares({ ...commute, out: "-", back: "B" }).ttc, 0);
assert.equal(compareFares({ ...commute, method: "bank" }).baseline, "bank");
assert.equal(estimate("transit", sampleFare("monthly")).gap, 150);
assert.equal(estimate("transit", sampleFare("weekly")).gap, 160);
const everyDay = (month) => monthDates(month).map((_, i) => i + 1);
const all = { ...commute, days: everyDay(commute.month), out: "T", back: "T" };
assert.equal(compareFares(all).ttcPaid, 47);
assert.equal(compareFares({ ...all, month: "2026-08" }).ttcPaid, 62);
assert.equal(monthDates("2028-02").length, 29);
assert.equal(monthDates("2027-02").length, 28);
assert.equal(compareFares({ ...all, month: "2027-05" }).weeks.length, 6);
assert.equal(compareFares({ ...all, month: "2027-05", days: [1] }).weeks[0].monday, "2027-04-26");
assert.equal(compareFares({ ...all, month: "2027-05", days: [31] }).weeks[0].monday, "2027-05-31");
const fullWeek = compareFares({
  ...commute,
  month: "2026-06",
  days: everyDay("2026-06").slice(0, 7),
  back: "B",
});
assert.deepEqual([fullWeek.btStarts, fullWeek.btPaid, fullWeek.bt], [14, 12, 4260]);
assert.equal(fullWeek.options.find((o) => o.id === "bank").cost, 6650);
assert.equal(fullWeek.passes, 1);
assert.equal(compareFares({ ...commute, days: [] }).bt, 0);
for (const change of [
  { method: "cash" },
  { out: "-1" },
  { out: "-", back: "-" },
  { month: "2025-01" },
  { month: "bad" },
  { month: "2026-13" },
  { days: [1, 1] },
  { days: [3, 2] },
  { days: [0] },
  { days: [1.5] },
  { days: [32] },
  { month: "2027-02", days: [29] },
  { days: "1" },
  { data: true },
])
  assert.throws(() => compareFares({ ...commute, ...change }));

// Independently enumerate every combination of four weekly pass purchases
// for every distribution of 22 travel days over four complete calendar weeks.
let schedules = 0,
  monthlyBefore = 0,
  monthlyAfter = 0;
for (let a = 0; a <= 7; a++)
  for (let b = 0; b <= 7; b++)
    for (let c = 0; c <= 7; c++) {
      const d = 22 - a - b - c;
      if (d < 0 || d > 7) continue;
      const blocks = [a, b, c, d];
      const days = blocks.flatMap((n, i) => Array.from({ length: n }, (_, j) => 1 + 7 * i + j));
      const plan = { ...sampleFare("monthly"), days };
      const r = estimate("transit", plan);
      const costs = Array.from({ length: 16 }, (_, mask) =>
        blocks.reduce((total, n, i) => total + ((mask >> i) & 1 ? 3950 : Math.min(n * 2, 12) * 355), 0),
      );
      assert.equal(r.best.cost, Math.min(14850, ...costs));
      assert.equal(r.bt, costs[0]);
      schedules++;
      if (costs[0] > 14850) monthlyBefore++;
      if (r.best.id === "pass") monthlyAfter++;
    }
assert.deepEqual([schedules, monthlyBefore, monthlyAfter], [84, 50, 6]);

for (const [kind, raw] of Object.entries(examples)) {
  const r = estimate(kind, raw);
  const text = encodePlan(kind, raw, r.best.id);
  assert.deepEqual(openPlan(text, kind).input, raw);
  for (const k of Object.keys(raw)) {
    for (const v of [null, [], true, "", "NaN", "-1", "1e3", "0.001", "0000000000", "1,200"]) {
      assert.throws(() => estimate(kind, { ...raw, [k]: v }));
    }
  }
}
const annual = estimate("subscriptions", examples.subscriptions);
assert.equal(annual.firstBetter, 10);
assert.equal(annual.gap, 1090);
assert.equal(estimate("subscriptions", { ...examples.subscriptions, months: "9" }).best.id, "monthly");
assert.equal(
  estimate("subscriptions", { ...examples.subscriptions, monthly: "0" }).firstBetter,
  undefined,
);
assert.equal(estimate("cards", examples.cards).gap, 4100);
assert.equal(estimate("cards", { ...examples.cards, limit: "0" }).best.id, "free");
assert.equal(estimate("cards", { ...examples.cards, spend: "0.50" }).freeRewards, 1);
assert.throws(() => estimate("cards", { ...examples.cards, premium: "100.01" }));
const broker = estimate("investing", examples.investing);
assert.deepEqual(
  broker.options.map((x) => x.cost),
  [27900, 22300],
);
assert.equal(broker.later, 20600);
const max = "999999999.99";
const huge = estimate("investing", {
  ...examples.investing,
  assets: max,
  currentRate: "100",
  currentFee: max,
  trades: "9999",
  converted: max,
  currentFx: "100",
});
assert.equal(huge.options[0].cost, 99999999999 * 10001);

const planText = encodePlan("transit", commute, "pay");
const plan = openPlan(planText, "transit");
for (const mutation of [
  { choice: "mix" },
  { kind: "subscriptions" },
  { schema: "x" },
  { amount: 0 },
  { input: { ...commute, ref: "secret" } },
]) {
  assert.throws(() => openPlan(JSON.stringify({ ...plan, ...mutation }), "transit"));
}
assert.throws(() => openPlan(planText, "cards"));
assert.throws(() => openPlan("Hello", "transit"));
assert.throws(() => openPlan(" ".repeat(8193), "transit"));
const { rows, ignored } = bankRows(
  "Date,Amount,Currency,Merchant,Status,Account Number\n2026-10-31,-78.10,CAD,TestName,posted,123456\n2026-11-01,-72.60,CAD,TestName,posted,123456\n2026-11-01,1,CAD,TestName,posted,123456\n2026-11-03,-2,USD,TestName,posted,123456\n2026-11-04,-4,CAD,TestName,pending,123456\n2026-11-05,0,CAD,TestName,posted,123456",
);
assert.equal(ignored, 3);
assert.doesNotMatch(JSON.stringify(rows), /TestName|123456/);
assert.deepEqual(reconcilePlan(plan, rows), {
  low: -100,
  high: 15070,
  unresolved: 3,
  included: 0,
  planned: 15070,
  deltaLow: -15170,
  deltaHigh: 0,
});
rows[0].scope = "include";
rows[1].scope = "include";
rows[1].service = "2026-10-31";
rows[2].scope = "ignore";
assert.equal(reconcilePlan(plan, rows).deltaHigh, 0);
assert.equal(rows[1].posted, "2026-11-01");
rows[1].service = "2026-11-01";
assert.throws(() => reconcilePlan(plan, rows));
assert.throws(() => bankRows("Date,Amount,Currency\n2026-10-15,10,USD"));
assert.throws(() => bankRows("Date,Amount\n" + "2026-10-02,-1\n".repeat(201)));
assert.throws(() => bankRows("Date,Amount\n2026-02-30,-2.25"));
assert.throws(() => bankRows("Date,Amount,Account Number\n2026-01-01,-2,a\n2026-01-01,-2,b"));

let masks = 0;
for (let steps = 1; steps <= 6; steps++)
  for (let mask = 0; mask < 2 ** steps; mask++) {
    for (const fee of [0, 1, 25, 100]) {
      const state = [steps, mask, 5],
        series = tape.slice(0, 84 + 20 * steps);
      const r = paperChoices({ state, series }, fee);
      assert.deepEqual(r, paperChoices({ state, series: tape }, fee));
      assert.equal(r.selected.account, replay([steps, mask, fee]).account);
      for (const [i, f] of r.flips.entries()) {
        const alternate = mask + ((mask >> i) & 1 ? -1 : 1) * 2 ** i;
        assert.equal(f.alternative, replay([steps, alternate, fee]).account);
        assert.equal(f.delta, f.alternative - r.selected.account);
      }
      masks++;
    }
  }
assert.equal(masks, 504);
assert.throws(() => paperChoices({ state: [0, 0, 0], series: tape }, 0));
assert.throws(() => paperChoices({ state: [1, 0, 0], series: tape.slice(0, 100) }, 0));
console.log(
  "84 schedules × 16 purchase combinations, 504 paper paths, costs, file privacy, import and date bounds passed.",
);
await import("./test-transfer-match.mjs");
