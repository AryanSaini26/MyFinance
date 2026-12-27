import assert from "node:assert/strict";
import { may, scenario, snapshot } from "../public/myfinance/scenario.mjs";
import { example, nextPayday, project } from "../public/myfinance/cashflow.mjs";
import { apply, blank } from "../public/myfinance/ledger.mjs";

const cases = [];
function compare(base, settings = {}) {
  const result = scenario(base, settings);
  assert.equal(result.days.length, 90);
  cases.push({ base, settings: { buffer: 10000, rate: 135, ...settings }, result });
  return result;
}
const original = structuredClone(may);
const sameDay = { ...example, opening: 0, moving: 0, weekly: 0, rent: 130000,
  payday: "2027-05-01", pay: 350000, every: 0 };
const bridged = project("2027-05", sameDay);
assert.equal(bridged.low.label, "Rent");
assert.equal(bridged.low.balance, -130000);
assert.deepEqual(bridged.days[0], { date: "2027-05-01", minimum: -130000, balance: 220000 });
assert.deepEqual(nextPayday(bridged), {
  start: "2027-05-01", opening: 0, payday: "2027-05-01", low: bridged.low,
});
const later = nextPayday(bridged, "2027-05-02");
assert.equal(later.payday, null);
assert.deepEqual(later.low, { label: "Opening cash", date: "2027-05-02", balance: 220000 });
assert.equal(nextPayday(bridged, "2027-05-31"), null);
const afterPay = project("2027-05", example, {}, 30, 0, 200000, "2027-05-15");
assert.ok(afterPay.low.balance < 0);
const before = nextPayday(afterPay);
assert.deepEqual([before.payday, before.low.date, before.low.balance, before.low.label],
  ["2027-05-14", "2027-05-08", 13000, "Weekly spending"]);
const shifted = nextPayday(project("2027-05", example, {}, 30, 7));
assert.deepEqual([shifted.payday, shifted.low.date, shifted.low.balance], ["2027-05-21", "2027-05-15", -1500]);
const noCash = { ...sameDay, rent: 0, pay: 0, transfer: 60000, target: 60000 };
const nominal = project("2027-05", noCash);
assert.equal(nominal.balance, -60000);
assert.equal(nominal.savings, 60000);
assert.equal(nominal.reached, null);
assert.equal(nominal.unfunded[0].date, "2027-05-28");
assert.equal(nextPayday(nominal).payday, null);
assert.equal(nextPayday(nominal).low.balance, -60000);
const skip = project("2027-05", noCash, {}, 30, 0, 0, "2027-05-01", { skipIfShort: true });
assert.equal(nextPayday(skip).low.balance, 0);
assert.deepEqual([skip.balance, skip.savings, skip.reached, skip.skipped.length], [0, 0, null, 1]);
const covered = project("2027-05", { ...noCash, opening: 60000 });
assert.equal(covered.reached, "2027-05-28");
assert.equal(covered.unfunded.length, 0);
const shortSchedule = snapshot("2027-05", { flow: noCash, expenses: [] });
assert.equal(scenario(shortSchedule).low, -180000);
assert.equal(scenario(shortSchedule, { skipIfShort: true }).low, 0);
assert.equal(scenario(shortSchedule, { skipIfShort: true }).balance, 0);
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
assert.equal(nextPayday(project(month, flow, state.months)).payday, null);
const leap = project(month, flow, state.months, 90);
assert.equal(nextPayday(leap).low.balance, -129);
const feb = nextPayday(leap, "2028-02-01");
assert.deepEqual([feb.opening, feb.payday, feb.low.date, feb.low.balance],
  [-6, "2028-02-29", "2028-02-29", -130]);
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
