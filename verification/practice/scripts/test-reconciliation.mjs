import assert from "node:assert/strict";
import { cap, parseBank, rbc } from "../public/myfinance/bank-file.mjs";
import { readBalance, reconcile } from "../public/myfinance/reconciliation.mjs";

const read = csv => parseBank(csv).entries;
const check = (csv, a, b, unit = "CAD") => reconcile(read(csv), unit, a, b);
const header = "Date,Amount,Balance";
const a = "2028-02-28", b = "2028-02-29", c = "2028-03-01";
assert.equal(readBalance("  "), null);
assert.equal(readBalance("-0.00"), 0);
assert.equal(readBalance(" -0.1 "), -10);
assert.equal(readBalance("9999999999.99"), 999999999999);
for (const x of ["1,000", "1.", "1.001", "1e2", "$1", "12345678901", "NaN"])
  assert.throws(() => readBalance(x), /decimal places/);

// Quoting a comma in a header must never shift a USD amount into CAD.
const usd = 'Chequing,Private123,2/29/2028,,"Shop, Ontario",,,-1.00';
const bank = parseBank([rbc, usd].join("\n"));
assert.equal(bank.format, "RBC");
assert.equal(bank.entries[0].unit, "USD");
assert.equal(bank.entries[0].amount, -100);
assert.doesNotMatch(JSON.stringify(bank), /Private123|Shop|Ontario|Chequing/);
assert.throws(() => read('"Account Type,Account Number",Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$\nChequing,2/29/2028,,Shop,,,-1'), /RBC/);
for (const other of [usd.replace("Chequing", "Savings"), usd.replace("123", "456")])
  assert.throws(() => read([rbc, usd, other].join("\n")), /one account/);
for (const bad of [
  "Date,Amount,Balance,Running Balance\n" + a + ",1,2,3",
  "Date,Amount,Status\n" + a + ",1,unknown",
  "Date,Amount,Currency\n" + a + ",1,EUR",
  "Date,Amount,Balance\n" + a + ",1,12.001",
  "Date,Amount,Balance\n" + a + ',1,"12,34"',
]) assert.throws(() => read(bad));
const large = read([header, a + ',0,"100,000,000.01"', b + ',0,100000000.01'].join("\n"));
assert.deepEqual(large.map(e => e.balance), [10000000001, 10000000001]);
const prefix = "Date,Amount,Description\n" + a + ",1,é";
const full = prefix + "x".repeat(cap - Buffer.byteLength(prefix));
assert.equal(read(full).length, 1);
assert.throws(() => read(full + "x"), /500 KB/);
const many = "Date,Amount" + ("\n" + b + ",0.01").repeat(5000);
assert.equal(check(many, 0, 5000).credits, 5000);
assert.throws(() => read(many + "\n" + b + ",1"), /5,000/);

// The account includes transfers and refunds, across month boundaries, in
// native cents. Pending rows and other currencies cannot affect checkpoints.
const mixed = [
  "Date,Debit,Credit,Running Balance,Currency,Category,Status",
  a + ",,0.11,0.10,CAD,Refund,posted",
  c + ",,10,13,USD,Income,cleared",
  b + ",0.10,,0.00,CAD,Transfer,settled",
  a + ",999,,ignored,CAD,Bills,pending",
  b + ",0.01,,-0.01,CAD,Bills,completed",
  c + ",0.01,,-0.02,CAD,Bills,",
];
const cad = check(mixed.join("\n"), -1, -2);
assert.equal(cad.state, "balanced");
assert.deepEqual([cad.credits, cad.debits, cad.count, cad.checked, cad.pending], [11, 12, 4, 4, 1]);
assert.deepEqual(cad.daily, [
  { date: a, count: 1, net: 11, balance: 10 },
  { date: b, count: 2, net: -11, balance: -1 },
  { date: c, count: 1, net: -1, balance: -2 },
]);
assert.equal(check(mixed.join("\n"), 300, 1300, "USD").state, "balanced");
const reversed = read([mixed[0], ...mixed.slice(1).reverse()].join("\n"));
const frozen = structuredClone(reversed);
const newest = reconcile(reversed, "CAD", -1, -2);
assert.deepEqual(reversed, frozen);
assert.deepEqual(newest.daily, cad.daily);
assert.deepEqual(newest.trace.map(r => r.line), [7, 5, 3, 2]);
assert.equal(newest.state, "balanced");

const movements = [a + ",200,1200", b + ",-50,1150", c + ",-25,1125"];
const report = (rows, opening = 100000, closing = 112500) =>
  check([header, ...rows].join("\n"), opening, closing);
const missing = report([movements[0], movements[2]]);
assert.equal(missing.difference, 5000);
assert.deepEqual(missing.firstGap, { line: 3, day: c, expected: 117500, balance: 112500, delta: 5000 });
const extra = report([movements[0], movements[1], movements[1], movements[2]]);
assert.equal(extra.difference, -5000);
assert.equal(extra.firstGap.line, 4);
assert.equal(extra.trace.at(-1).expected, 112500); // re-anchor after the bad row
const offset = report([movements[0], b + ",-40,1150", c + ",-35,1125"]);
assert.equal(offset.difference, 0);
assert.equal(offset.state, "difference");
assert.equal(offset.firstGap.delta, 1000);
assert.equal(offset.trace.filter(r => r.expected !== r.balance).length, 2);

for (const rows of [[movements[0], movements[2], movements[1]],
                    movements.map(m => a + m.slice(10))]) {
  const ambiguous = report(rows);
  assert.equal(ambiguous.state, "totals");
  assert.equal(ambiguous.ordered, false);
  assert.equal(ambiguous.checked, 0);
  assert.ok(ambiguous.trace.every(r => r.expected === null));
}
const partial = report([movements[0], b + ",-50,", movements[2]]);
assert.equal(partial.state, "totals");
assert.equal(partial.checked, 2);
assert.equal(partial.trace[2].expected, 112500);
const noOpening = report(movements, null);
assert.equal(noOpening.state, "unverified");
assert.equal(noOpening.checked, 2);
assert.equal(noOpening.computed, null);
assert.equal(noOpening.difference, null);
assert.ok(noOpening.daily.every(d => d.balance === null));
assert.equal(report(movements, 100000, null).state, "unverified");
assert.equal(check("Date,Amount,Status\n" + a + ",1,pending", 0, 0).state, "unverified");

// Gross totals, temporary daily balances and signed differences must each
// remain exact even when the final net would fit in a JavaScript number.
const max = Number.MAX_SAFE_INTEGER;
const amounts = (...xs) => xs.map((amount, i) => ({ unit: "CAD", day: [a,b,c][i], amount }));
for (const [rows, start, end] of [
  [amounts(max, 1, -max), 0, 1],
  [amounts(1, -1), max, max],
  [amounts(-1), 0, max],
  [[], null, max + 1],
  [amounts("-1"), 0, -1],
  [[{ ...amounts(0)[0], balance: 0.5 }], null, null],
]) assert.throws(() => reconcile(rows, "CAD", start, end), /supported range/);

console.log("Statement checks passed for native currencies, ordering, checkpoints, reversals and limits.");
