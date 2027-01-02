import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseStatement } from "../../practice/public/myfinance/ofx.mjs";
import {
  accountEvidence,
  accountScope,
  evidenceFor,
} from "../../practice/public/myfinance/bank-file.mjs";

const parse = (name) =>
  parseStatement(readFileSync(new URL(name, import.meta.url), "utf8")).entries;
const statement = parse("statement.csv");
const ledger = parse("ledger.csv");
const postings = (rows) => rows.map(({ day, amount }) => [day, amount]);
assert.deepEqual(postings(statement), [
  ["2026-11-02", 4000],
  ["2026-11-04", -1250],
]);
assert.deepEqual(postings(ledger), postings(statement));
for (const [a, b] of [
  [statement, ledger],
  [ledger, statement],
]) {
  assert.equal(accountScope(a, b), "unknown");
  assert.equal(await accountEvidence(a), null);
  for (const row of a) assert.equal(evidenceFor(row).ref, null);
}
console.log(
  "Identical postings. No reusable reference or automatic account match.",
);
