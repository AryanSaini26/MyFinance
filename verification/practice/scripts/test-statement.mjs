import assert from "node:assert/strict";
import { compareStatement, postExpenses } from "../public/myfinance/statement.mjs";
import { apply, blank, kinds } from "../public/myfinance/ledger.mjs";

const month = "2028-02";
const initial = apply(blank(), {
  type: "plan", month, income: 250000, goal: 50000, limits: kinds.map(() => 0),
});
const file = [
  "\uFEFFTransaction Date,Description,Amount,Category",
  '2028-02-29,"Shop, ""Ontario""",-12.50,Groceries',
  "2028-02-29,Cafe,-12.50,Dining",
  '2028-02-04,Payroll,"2,000.00",Income',
  "2028-01-01,Transit,-12.50,Transport",
].join("\r\n");
const read = (csv, s = initial) => compareStatement(csv, month, s.months[month].expenses);
const result = read(file);
assert.equal(result.skipped, 2);
assert.equal(result.rows.length, 2);
assert.deepEqual(result.rows.map(r => r.kind), [1, 3]);
assert.ok(!JSON.stringify(result).includes("Ontario"));
const first = postExpenses(initial, month, result.rows.slice(0, 1));
assert.deepEqual(read(file, first).rows.map(r => r.matched), [true, false]);
const next = postExpenses(first, month, read(file, first).rows.filter(r => !r.matched));
assert.equal(first.months[month].expenses.length, 1);
assert.deepEqual(read(file, next).rows.map(r => r.matched), [true, true]);
assert.equal(read("Date,Debit,Credit\n2028-02-01,0.01,\n2028-02-01,,50").rows[0].amount, 1);
assert.equal(read('Date,CAD$\n2028-02-01,"-1,222.99"').rows[0].amount, 122299);
for (const bad of [
  "Date,Debit,Credit\n2028-02-10,1,2", "Date,Date,Amount\n2028-02-01,a,-1",
  "Date,Amount,Debit\n2028-02-01,-1,1", file + "\n2028-02-30,x,-1,Other",
  file + '\n2028-02-10,"x,-1,Other', file + "\n2028-02-10,x,-1.111,Other",
  file + "\n2028-02-01,x,-1e3,Other", "Date,Amount\n2028-02-11,-5,30",
  "Date,Amount,Currency\n2028-02-11,-5,USD", "x".repeat(512001),
]) assert.throws(() => read(bad));
assert.throws(() => postExpenses(initial, month, Array(301).fill(result.rows[0])));
assert.equal(initial.months[month].expenses.length, 0);
console.log("Guest statements passed calendar, quoting, money, matching and atomicity checks.");
