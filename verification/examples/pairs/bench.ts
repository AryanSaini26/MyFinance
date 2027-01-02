// Bundle locally with the two repositories checked out as siblings (see README).
import { match } from "../../../../ab/src/lib/reconciliation/match/matcher";
import { DEFAULT_MATCH_CONFIG } from "../../../../ab/src/lib/reconciliation/match/config";
import { reviewPostings } from "../../practice/public/myfinance/posting-window.mjs";
import assert from "node:assert/strict";

const date = (day) => "2027-05-" + String(day).padStart(2, "0");
const shop = "Example Coffee";
const amount = -2500;
function run(statement, ledger, days) {
  const statementRows = statement.map((day, i) => ({
    id: "S" + i,
    sourceRowNumber: i + 3,
    postedDate: date(day),
    amount,
    importedPayee: shop,
    raw: {},
    fingerprint: "fp-" + i,
  }));
  const actualTransactions = ledger.map((day, i) => ({
    id: "L" + i,
    accountId: "a",
    date: date(day),
    amount,
    payeeId: "p",
    payeeName: shop,
    importedPayee: null,
    categoryId: null,
    categoryName: null,
    notes: null,
    cleared: true,
    reconciled: false,
    importedId: null,
    transferId: null,
    scheduleId: null,
    isParent: false,
    isChild: false,
    parentId: null,
    splitLines: [],
  }));
  const graph = match({
    statementRows,
    actualTransactions,
    config: { ...DEFAULT_MATCH_CONFIG, dateToleranceDays: days },
  });
  const rows = (dates) =>
    dates.map((day, i) => ({ day: date(day), amount, line: i + 3 }));
  const result = reviewPostings(rows(statement), rows(ledger), days);
  const may7 = graph.ambiguous.find((q) => q.statementRowId === "S2");
  assert.equal(graph.matched.length, 0);
  assert.equal(graph.ambiguous.length, 3);
  assert.equal(may7.candidates.length, 3);
  const { possible, canBeUnpaired } = result.inspect("statement", 5);
  assert.equal(canBeUnpaired, false);
  assert.deepEqual(possible, days < 4 ? [5] : [3, 4, 5]);
  console.log({
    days,
    bankDay: 7,
    benchCandidates: may7.candidates.length,
    ledgerDaysInFullPairings: possible.map((n) => ledger[n - 3]),
  });
}
// The sample income row is outside this amount bucket. Preserve the UI line numbers.
for (const days of [2, 3, 4, 7]) run([4, 5, 7], [5, 6, 9], days);
