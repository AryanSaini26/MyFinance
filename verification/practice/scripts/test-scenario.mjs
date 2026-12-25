import assert from "node:assert/strict";
import { may, scenario, snapshot } from "../public/myfinance/scenario.mjs";
import { example, project } from "../public/myfinance/cashflow.mjs";
import { apply, blank } from "../public/myfinance/ledger.mjs";

const cases = [];
function compare(base, settings = {}) {
  const result = scenario(base, settings);
  assert.equal(result.days.length, 90);
  cases.push({ base, settings: { buffer: 10000, rate: 135, ...settings }, result });
  return result;
}
const original = structuredClone(may);
const onTime = compare(may), late = compare(may, { delay: 2 });
assert.deepEqual(onTime.days.slice(0, 5).map(d => d.balance), [105000, 239000, 109000, 109000, 89000]);
assert.deepEqual(late.days.slice(0, 5).map(d => d.balance), [105000, 105000, -25000, 109000, 89000]);
assert.deepEqual([late.first, late.low, late.below, late.balance], ["2027-05-05", -25000, 2, 89000]);
assert.equal(late.days[2].entries[0].label, "Rent");
const weaker = compare(may, { rate: 130, delay: 2, rent: true, extra: 51, when: "2027-05-06" });
assert.equal(weaker.balance, 58949);
assert.equal(weaker.low, -50051);
assert.deepEqual(may, original);
assert.throws(() => scenario(may, { delay: 1.5 }));
assert.throws(() => scenario(may, { extra: 1, when: "2027-08-01" }));

const month = "2028-01", id = "9c52776e-96a9-46a4-a686-c64462574977";
let state = apply(blank(), { type: "plan", month, income: 100000, goal: 0, limits: Array(6).fill(0) });
const flow = { ...example, payday: "2028-01-31", every: 30, rentDay: 31, rent: 124, opening: 0, weekly: 0, moving: 0, pay: 123 };
state = apply(state, { type: "schedule", month, flow });
state = apply(state, { type: "bill", month, id, kind: 0, amount: 5, day: "2028-01-29" });
state = apply(state, { type: "pay", month, id, paidOn: "2028-01-31" });
const base = snapshot(month, state.months[month]);
const calendar = compare(base), first = calendar.days[30];
assert.equal(first.minimum, -129);
assert.equal(first.balance, -6);
assert.equal(calendar.days[58].date, "2028-02-28");
assert.equal(calendar.days[59].entries[0].date, "2028-02-29");
assert.equal(calendar.days[89].balance, -7);
assert.deepEqual(calendar.days.map(d => d.balance), project(month, flow, state.months, 90).days.map(d => d.balance));
state.months[month].flow.opening = 100;
assert.equal(base.opening, 0);
const changed = compare(base, { cut: true, rent: true, delay: 2, extra: 1, when: "2028-02-01", buffer: 0 });
assert.equal(changed.days[32].entries[0].amount, 98);

const friday = { start: "2027-05-07", opening: -1, events: [
  { date: "2027-05-07", label: "Paycheque", amount: 175 },
  { date: "2027-05-07", label: "Refund", amount: 50 },
] };
const postponed = compare(friday, { delay: 1, holiday: "2027-05-10", buffer: 50 });
assert.deepEqual(postponed.days.slice(0, 5).map(d => d.balance), [49, 49, 49, 49, 224]);
assert.equal(postponed.first, friday.start);
assert.equal(postponed.low, -1);

if (process.argv.includes("--vectors")) process.stdout.write(JSON.stringify(cases));
else console.log("90-day calendar, saved schedule, combined changes and settlement checks passed.");
