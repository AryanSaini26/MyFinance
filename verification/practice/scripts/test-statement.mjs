import "./test-reconciliation.mjs";
import assert from "node:assert/strict";
import { compareStatement, postBatch, postExpenses, undoBatch } from "../public/myfinance/statement.mjs";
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
const rbc = "Account Type,Account Number,Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$";
const bank = [rbc,
  'Chequing,DEMO,2/1/2028,,"Cafe, Ontario",,-12.50,',
  "Chequing,DEMO,02/01/2028,,Cafe,,-12.50,",
  "Chequing,DEMO,02/02/2028,,Online Banking transfer,,-75,",
  "Chequing,DEMO,02/29/2028,,Lunch,,,-1.10",
].join("\n");
const fx = { rate: "1.350000", rateDate: "2028-02-01" };
const imported = compareStatement(bank, month, [], fx);
assert.equal(imported.format, "RBC");
assert.equal(imported.excluded["transfer or card payment"], 1);
assert.deepEqual(imported.rows.map(r => r.amount), [1250, 1250, 149]);
assert.deepEqual(imported.fx, fx);
assert.equal(imported.rows[0].day, "2028-02-01");
assert.throws(() => compareStatement("Date,CAD$,Currency\n2028-02-01,-1,USD", month, [], fx));
const review = read("Date,Amount,Status,Category\n2028-02-01,-10,Pending,Other\n2028-02-02,-10.05,Posted,Other\n2028-02-02,-8,Posted,Transfer");
assert.deepEqual(review.excluded, { pending: 1, "transfer or card payment": 1 });
assert.deepEqual(review.rows.map(r => r.amount), [1005]);
for (const options of [{}, { rate: "1.35" }, { ...fx, rate: "1e2" },
  { ...fx, rate: "1.2345678" }, { ...fx, rateDate: "2028-02-30" }])
  assert.throws(() => compareStatement(bank, month, [], options));
for (const input of [bank.replace(",,,-1.10", ",,-1,-1.10"),
  bank.replace("02/29/2028", "29/02/2028"), bank.replace("USD$", "USD")])
  assert.throws(() => compareStatement(input, month, [], fx));

const cash = "date,transaction,description,amount,balance,currency";
const activity = [
  "2028-02-01,PURCHASE,Cafe,-12.50,87.50,CAD",
  "2028-02-01,PURCHASE,Cafe,-12.50,75.00,CAD",
  "2028-02-02,INTERNAL_TRANSFER,Move,-45,30,CAD",
  "2028-02-03,PURCHASE,Transit,-5,25,CAD",
  "2028-02-04,REFUND,Transit,5,30,CAD",
];
const exported = [cash, ...activity].join("\n");
const { rows, ...report } = imported;
const [posted, batch] = postBatch(initial, month, { rows, report });
assert.ok(!/Cafe|Ontario|DEMO|Lunch/.test(JSON.stringify(batch)));
assert.equal(batch.receipt.addedCents, 2649);
assert.equal(compareStatement(bank, month, posted.months[month].expenses, fx).rows.every(r => r.matched), true);
const overlap = read(exported, posted);
assert.equal(overlap.format, "Wealthsimple Cash");
assert.deepEqual(overlap.rows.map(r => r.matched), [true, true, false]);
assert.deepEqual(overlap.excluded, { "transfer or card payment": 1, "credit or zero": 1 });
assert.equal(overlap.differences.CAD, 0);
assert.equal(read([cash, ...activity.toReversed()].join("\n")).differences.CAD, 0);
assert.equal(read(exported.replace("25,CAD", "24,CAD")).differences.CAD, 200);
assert.equal(read(exported.replace("25,CAD", ",CAD")).differences.CAD, null);
assert.deepEqual(undoBatch(posted, batch), initial);
const amended = apply(posted, { type: "amend", target: "expense", month, id: batch.entries[0].id,
  day: "2028-02-01", kind: 3, amount: 999 });
const later = postExpenses(amended, month, rows.slice(0, 1));
const after = undoBatch(later, batch);
assert.deepEqual(after.months[month].expenses.map(e => e.amount), [999, 1250]);
assert.equal(after.months[month].expenses[1].id, later.months[month].expenses.at(-1).id);
assert.equal(undoBatch(after, batch), after);
assert.throws(() => postBatch(initial, month, { rows: [rows[0], { ...rows[1], amount: 0 }] }));
assert.equal(initial.months[month].expenses.length, 0);
// A C$1,300 debit against a reserved C$1,300 moves money exactly once.
const planned = apply(blank(), {
  type: "plan", month, income: 350000, goal: 60000, limits: kinds.map(() => 0),
});
const rent = { type: "bill", id: crypto.randomUUID(), month, day: month + "-01", amount: 130000, kind: 0 };
const reserved = apply(planned, rent);
const rentFile = "Date,Amount,Category\n2028-02-01,-1300,Housing";
const debit = read(rentFile, reserved).rows[0];
assert.throws(() => postBatch(reserved, month, { rows: [debit] }), /Choose a bill/);
const match = { ...debit, billId: rent.id };
const [settled, linked] = postBatch(reserved, month, { rows: [match] });
assert.equal(settled.months[month].expenses[0].id, rent.id);
assert.equal(settled.months[month].bills.length, 0);
assert.deepEqual(linked.receipt.impact, {
  before: { available: 160000, spent: 0, reserved: 130000 },
  after: { available: 160000, spent: 130000, reserved: 0 },
});
assert.equal(linked.receipt.releasedCents, 130000);
assert.equal(linked.receipt.rows[0].line, 2);
assert.deepEqual(undoBatch(settled, linked), reserved);
assert.throws(() => postBatch(reserved, month, { rows: [match, match] }), /one bill/);
assert.throws(() => postBatch(settled, month, { rows: [match] }), /changed/);
const paidFirst = apply(reserved, { type: "pay", id: rent.id, month });
assert.deepEqual(paidFirst, settled);
const again = read(rentFile, paidFirst).rows[0];
assert.equal(again.matched, true);
assert.throws(() => postBatch(paidFirst, month, { rows: [again] }), /Choose/);
const [twice, deliberate] = postBatch(paidFirst, month, { rows: [{ ...again, choice: "purchase" }] });
assert.equal(twice.months[month].expenses.length, 2);
assert.deepEqual(undoBatch(twice, deliberate), paidFirst);
const [both, separate] = postBatch(reserved, month, { rows: [{ ...debit, choice: "purchase" }] });
assert.equal(both.months[month].bills.length, 1);
assert.equal(separate.receipt.impact.after.available, 30000);
assert.deepEqual(undoBatch(both, separate), reserved);
const edited = apply(settled, { type: "amend", target: "expense", month, id: rent.id,
  day: month + "-01", kind: 0, amount: 120000 });
assert.equal(undoBatch(edited, linked), edited);
const scheduled = apply(reserved, { type: "schedule", month, flow: {
  opening: 0, pay: 350000, payday: month + "-02", every: 0,
  rent: 0, rentDay: 1, weekly: 0, moving: 0, target: 0, transfer: 0, saveDay: 1, saved: 0,
} });
const [laterPay, proof] = postBatch(scheduled, month, { rows: [{ ...match, day: month + "-03" }] });
assert.equal(proof.receipt.impact.before.low.cents, -130000);
assert.equal(proof.receipt.impact.after.low.cents, 0);
assert.equal(proof.receipt.impact.after.available, 160000);
assert.deepEqual(undoBatch(laterPay, proof), scheduled);
const dual = apply(reserved, { ...rent, id: crypto.randomUUID(), day: month + "-03" });
const [dualPaid, bothLinks] = postBatch(dual, month, { rows: [
  { ...match, billId: dual.months[month].bills[1].id }, match,
] });
assert.deepEqual(undoBatch(dualPaid, bothLinks), dual);
const withOther = postExpenses(settled, month, [debit]);
const restored = undoBatch(withOther, linked);
assert.equal(restored.months[month].expenses[0].id, withOther.months[month].expenses[1].id);
assert.deepEqual(restored.months[month].bills, reserved.months[month].bills);
const transfers = [cash,
  "2028-02-02,INTERNAL_TRANSFER_OUT,Account,-300,700,CAD",
  "2028-02-03,TRANSFER_OUT,Account,-50,650,CAD",
  "2028-02-04,CREDIT_CARD_PAYMENT,Payment,-50,600,CAD",
].join("\n");
const moved = read(transfers);
assert.equal(moved.rows.length, 0);
assert.equal(moved.excluded["transfer or card payment"], 3);
assert.equal(moved.differences.CAD, 0);
const uncertain = read("Date,Description,Amount\n2028-02-04,Interac e-transfer to Cafe,-25").rows[0];
assert.equal(uncertain.uncertain, true);
assert.throws(() => postBatch(planned, month, { rows: [uncertain] }), /Choose/);
const [confirmed] = postBatch(planned, month, { rows: [{ ...uncertain, choice: "purchase" }] });
assert.equal(confirmed.months[month].expenses[0].amount, 2500);
assert.ok(!JSON.stringify(uncertain).includes("Cafe"));
// The calendar reserves rent even when no bill was entered. Use the same
// month-end clamp as the forecast, including the leap year boundary.
for (const date of ["2027-02-28", "2028-02-29", "2028-04-30", "2028-05-31"]) {
  const m = date.slice(0, 7);
  const base = apply(blank(), { type: "plan", month: m, income: 350000, goal: 60000, limits: kinds.map(() => 0) });
  const flow = { ...scheduled.months[month].flow, payday: m + "-14", rentDay: 31, rent: 130000 };
  const plan = apply(base, { type: "schedule", month: m, flow });
  const [row] = compareStatement("Date,Amount\n" + date + ",-1300", m, []).rows;
  assert.throws(() => postBatch(plan, m, { rows: [row] }), /Choose/);
  const [updated, record] = postBatch(plan, m, { rows: [{ ...row, choice: "purchase" }] });
  assert.equal(record.receipt.impact.before.available, 160000);
  assert.equal(record.receipt.impact.after.available, 30000);
  assert.deepEqual(undoBatch(updated, record), plan);
  assert.doesNotThrow(() => postBatch(plan, m, { rows: [{ ...row, amount: 129999 }] }));
  assert.doesNotThrow(() => postBatch(plan, m, { rows: [{ ...row, day: m + "-03" }] }));
}
// A Saturday rent debit can post on Monday. Only flag the selected
// month and always leave an explicit separate-purchase path.
for (const rentDay of [1, 15, 29]) {
  const flow = { ...scheduled.months[month].flow, rent: 130000, rentDay };
  const plan = apply(initial, { type: "schedule", month, flow });
  for (const d of [1, 2, 3, 4, 12, 13, 14, 15, 16, 17, 18, 26, 27, 28, 29]) {
    const [row] = read(`Date,Amount\n${month}-${String(d).padStart(2,"0")},-1300`).rows;
    const post = () => postBatch(plan, month, { rows: [row] });
    if (Math.abs(d - rentDay) <= 2) assert.throws(post, /Choose/);
    else assert.doesNotThrow(post);
  }
}
console.log("Guest statements passed calendar, quoting, money, bill matching, transfers and atomicity checks.");
