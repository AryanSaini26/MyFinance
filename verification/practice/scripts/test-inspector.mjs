import assert from "node:assert/strict";
import { example, project } from "../public/myfinance/cashflow.mjs";
import { traceIndex, firstMove } from "../public/myfinance/inspector.mjs";

const start = "2027-05";
const day = start + "-14";
const schedule = project(start, example);
const trace = traceIndex(schedule, 0);
assert.equal(trace[0].earlier, -1);
assert.equal(trace[0].later, 7);
assert.equal(trace[1].earlier, 0);
assert.equal(trace.at(-1).later, -1);
assert.equal(trace[13].minimum, 13000);
assert.equal(trace[13].balance, 175000);
assert.equal(trace[13].room.room, 13000);
assert.equal(firstMove(schedule, 0, 13000, day), null);
assert.equal(firstMove(schedule, 0, 13001, day), "2027-05-15");
assert.equal(firstMove(schedule, 13001, 100, day), null); // Earlier, independent breach.
assert.equal(firstMove(schedule, 14000, 25000, "2027-05-01"), null); // Gap before the proposed move.
assert.equal(firstMove(project(start, example, {}, 30, 7), 0, 25000, "2027-05-01"), null);
assert.equal(firstMove(schedule, 0, 500000, day), null);

const posted = { [start]: { expenses: [{day, kind:4, amount:8800}], bills: [] } };
const linked = traceIndex(project(start, example, posted), 4200);
assert.deepEqual(linked[13].rows.map(r => [r.label, r.amount, r.balance]), [
  ["Bills expense",-8800,4200], ["Paycheque",162000,166200],
]);
assert.equal(linked[13].room.room, 0);
const skipped = project(start, {...example,transfer:20000,saveDay:14}, posted, 30, 0, 0, day, {skipIfShort:true});
assert.equal(traceIndex(skipped, 0)[13].room, undefined);
const unpaid = project(start, {...example,transfer:20000,saveDay:10}, {}, 30, 0, 0, day, {skipIfShort:true});
const entries = traceIndex(unpaid, 0);
assert.equal(entries[7].later, 9);
assert.equal(entries[9].skipped.required, 20000);
assert.equal(entries[9].balance, entries[9].opening);
assert.equal(entries[13].earlier, 9);
assert.equal(traceIndex(skipped, 0, null, 300, day)[13].move, null);

// Check each running balance and date jump independently. Verify the proposed
// move by replaying every candidate date in order, including before deposits.
let cases = 0;
for (const horizon of [30,60,90]) for (const delay of [0,7]) {
  const base = project(start, example, posted, horizon, delay);
  for (const buffer of [0,4200,4201]) {
    const calendar = traceIndex(base, buffer);
    for (const [i, d] of calendar.entries()) {
      let balance = d.opening, low = balance;
      for (const row of d.rows) {
        balance += row.amount;
        assert.equal(balance, row.balance);
        low = Math.min(balance, low);
      }
      assert.equal(balance, d.balance);
      assert.equal(low, d.minimum);
      assert.equal(d.earlier, calendar.findLastIndex((x,j) => j < i && x.rows.length));
      assert.equal(d.later, calendar.findIndex((x,j) => j > i && x.rows.length));
      cases++;
    }
    for (const cost of [1,4200,4201,25000,300000]) {
      const expected = base.days.slice(13).find(d =>
        project(start, example, posted, horizon, delay, cost, d.date).low.balance >= buffer);
      const actual = firstMove(base, buffer, cost, day);
      assert.equal(actual, expected?.date === day ? null : expected?.date ?? null);
    }
  }
}
console.log(cases, "daily posting traces and 90 purchase rescheduling comparisons passed");
