import assert from "node:assert/strict";
import { accountEvidence, accountScope, cap, parseBank, rbc } from "../public/myfinance/bank-file.mjs";
import { comparePostings, compareDays, readBalance, reconcile } from "../public/myfinance/reconciliation.mjs";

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
  { date: a, count: 1, credits: 11, debits: 0, net: 11, balance: 10 },
  { date: b, count: 2, credits: 0, debits: 11, net: -11, balance: -1 },
  { date: c, count: 1, credits: 0, debits: 1, net: -1, balance: -2 },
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

// One missing transfer shifts every later balance, but only one date differs.
const complete = report(movements).daily;
assert.deepEqual(compareDays([], []), []);
assert.deepEqual(compareDays(complete, noOpening.daily), []);
assert.deepEqual(compareDays(missing.daily, complete), [
  { date: b, statement: null, ledger: complete[1] },
]);
assert.deepEqual(compareDays(complete, missing.daily), [
  { date: b, statement: complete[1], ledger: null },
]);
const oldSnapshot = Object.freeze([complete[2], complete[0]]);
assert.deepEqual(compareDays([complete[1]], oldSnapshot), [
  { date: a, statement: null, ledger: complete[0] },
  { date: b, statement: complete[1], ledger: null },
  { date: c, statement: null, ledger: complete[2] },
]);
assert.deepEqual(compareDays(complete, newest.daily).map(d => d.date), [a, b, c]);
assert.deepEqual(compareDays(complete, complete.toReversed()), []);
assert.deepEqual(compareDays(complete, offset.daily), [
  { date: b, statement: complete[1], ledger: offset.daily[1] },
  { date: c, statement: complete[2], ledger: offset.daily[2] },
]);

// Equal daily net can hide repeated debits or different gross movement.
const posted = (...values) => check("Date,Amount\n" +
  values.map(v => b + "," + v).join("\n"), 0, null).daily;
const repeated = posted("-12.50", "-12.50"), combined = posted("-25");
assert.deepEqual(compareDays(repeated, combined), [
  { date: b, statement: repeated[0], ledger: combined[0] },
]);
const refunded = posted("10", "-10"), larger = posted("11", "-11");
assert.deepEqual(refunded[0], { date: b, count: 2, credits: 1000, debits: 1000, net: 0, balance: 0 });
assert.deepEqual(compareDays(refunded, larger), [
  { date: b, statement: refunded[0], ledger: larger[0] },
]);
// Matching daily totals cannot prove individual transactions are identical.
assert.deepEqual(compareDays(repeated, posted("-5", "-20")), []);
const zero = posted("0");
assert.deepEqual(compareDays([], zero), [{ date: b, statement: null, ledger: zero[0] }]);
assert.deepEqual(compareDays(complete, [{ ...complete[0], net: 0 }, ...complete.slice(1)]),
  [{ date: a, statement: complete[0], ledger: { ...complete[0], net: 0 } }]);

// Gross totals, temporary daily balances and signed differences must each
// remain exact even when the final net would fit in a JavaScript number.
const max = Number.MAX_SAFE_INTEGER;
const edge = { date: b, count: 2, credits: max, debits: max, net: 0, balance: 0 };
const cent = { ...edge, credits: max - 1, net: -1, balance: -1 };
assert.deepEqual(compareDays([edge], [cent]), [{ date: b, statement: edge, ledger: cent }]);
for (const invalid of [
  [edge, edge], [{ ...edge, date: "2027-02-29" }], [{ ...edge, credits: max + 1 }],
  [{ ...edge, count: 1.5 }], [{ ...edge, debits: -1 }], [{ date: b, count: 2, net: 0 }],
]) {
  assert.throws(() => compareDays(invalid, []));
  assert.throws(() => compareDays([], invalid));
}
const amounts = (...xs) => xs.map((amount, i) => ({ unit: "CAD", day: [a,b,c][i], amount }));
for (const [rows, start, end] of [
  [amounts(max, 1, -max), 0, 1],
  [amounts(1, -1), max, max],
  [amounts(-1), 0, max],
  [[], null, max + 1],
  [amounts("-1"), 0, -1],
  [[{ ...amounts(0)[0], balance: 0.5 }], null, null],
]) assert.throws(() => reconcile(rows, "CAD", start, end), /supported range/);

console.log("Statement checks passed for currencies, checkpoints, daily ledger differences and exact cents.");

const postings = xs => reconcile(xs.map(amount => ({ day: b, amount, unit:"CAD" })), "CAD", 0, 0);
const twins = postings([-1250, -1250]), swapped = postings([-500,-2000]);
assert.equal(compareDays(twins.daily, swapped.daily).length, 0);
const [split] = comparePostings(twins, swapped);
assert.deepEqual(split.left, { count: 2, first: -1250 });
assert.deepEqual(split.right, { count: 2, first: -500 });
assert.equal(comparePostings(twins, postings([-1250]))[0].left.count, 1);
assert.deepEqual(comparePostings(swapped, postings([-2000, -500])), []);
assert.throws(() => comparePostings(twins, { ...swapped, currency: "USD" }), /currency/);

// IDs are compared only in the original parser session. Do not attach them to
// the public entries, report, or any serializable clone of the file.
function account(id, field="Account ID", type="Chequing") {
  return read(["Date,Amount," + field + ",Account Type", [a,1,id,type].join(",")].join("\n"));
}
const statement = account("000004");
const same = account("000004","Account Number","CHEQUING");
const other = account("000005");
assert.equal(accountScope(statement, same), "same");
assert.equal(accountScope(statement, other), "different");
assert.equal(accountScope(statement, account("4")), "different");
assert.equal(accountScope(statement, account("000004","Account","Savings")), "different");
assert.equal(accountScope(statement, account("000004","Account")), "unknown");
assert.equal(accountScope(statement, structuredClone(statement)), "unknown");
assert.equal(accountScope(statement, read(header+"\n"+a+",1,1")), "unknown");
for (const id of ["", "xx0004", "****0004", "•••0004", "Unknown", "N/A"]) {
  assert.equal(accountScope(statement, account(id)), "unknown");
  assert.equal(await accountEvidence(account(id)), null);
}
assert.equal(await accountEvidence(structuredClone(statement)), null);
const proof = await accountEvidence(statement);
assert.match(proof, /^[a-f0-9]{64}$/);
assert.equal(proof, await accountEvidence(same));
assert.notEqual(proof, await accountEvidence(other));
assert.notEqual(proof, await accountEvidence(account("000004","Account ID","Savings")));
assert.doesNotMatch(JSON.stringify([statement, reconcile(statement,"CAD",0,100)]), /000004|chequing/i);

// Test every positive split in cents with one combined debit of C$25.
const revisions = new Set();
for (let first = 1; first <= 1250; first++) {
  const split = postings([-first, first-2500]);
  const pair = comparePostings(split, twins);
  assert.equal(pair.length, first === 1250 ? 0 : 1);
  if (!pair.length) continue;
  assert.deepEqual(pair[0].amounts, [[[-first,1], [first-2500,1]], [[-1250,2]]]);
  assert.equal(pair[0].evidence, comparePostings(postings([first-2500,-first]),twins)[0].evidence);
  revisions.add(pair[0].evidence);
}
assert.equal(revisions.size,1249);
// Matching rows are part of the evidence, even when their contributions cancel.
const paired = n => comparePostings(postings([-123, n]), postings([-124, n]))[0];
assert.deepEqual(paired(1).amounts, paired(2).amounts);
assert.notEqual(paired(1).evidence, paired(2).evidence);
console.log("Local identity boundaries and 1,249 same-total review revisions passed.");

// Preserve the denomination of a single signed column. Never choose between
// two amount sources by column position or by an apparently consistent total.
for (const headings of ["Amount (CAD),Amount (USD)", "Amount (USD),Amount (CAD)",
  "Amount,Amount (USD)", "Amount (GHS),Amount (CAD)", "Amount,Amount [EUR]",
  "Amount,Debit (USD)", "Amount,Amount USD", "Amount (USD),Amount (USD)"]) {
  assert.throws(() => read("Date," + headings + "\n" + a + ",150,10"), /amount/i);
}
for (const unit of ["CAD","USD"]) {
  const label = "Date,Amount (" + unit + ")";
  const row = read(label + "\n" + a + ",-10.05")[0];
  assert.equal(row.unit, unit);
  assert.equal(row.amount, -1005);
  assert.equal(read(label + ",Currency\n" + a + ",1," + unit)[0].unit, unit);
  assert.throws(() => read(label + ",Currency\n" + a + ",1," + (unit === "CAD" ? "USD" : "CAD")), /Conflicting currency/);
}
for (const values of ["10,4,", "-4,4,", "4,,4", "10,,4", "-10,,10"]) {
  assert.throws(() => read("Date,Amount,Debit,Credit\n" + a + "," + values), /Both formats/);
}
