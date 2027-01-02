// An experiment with unlinked holds. No transaction is created or modified.
import { reviewPostings } from "../../practice/public/myfinance/posting-window.mjs";
import { dayOK, dateAt } from "../../practice/public/myfinance/cashflow.mjs";

// Input dates are institution-local calendar dates. Amounts are signed minor units.
// Keep known replacements, corrections and cancelled holds out of the input.
export function candidates(holds, booked) {
  const groups = new Map();
  for (const [side, rows] of [holds, booked].entries()) {
    const seen = new Set();
    for (const row of rows) {
      const keys = [
        row.source,
        row.connection,
        row.account,
        row.currency,
        row.id,
      ];
      if (
        !keys.every(
          (s) => typeof s === "string" && s.trim() && s === s.trim(),
        ) ||
        !/^[A-Z]{3}$/.test(row.currency) ||
        !dayOK(row.day) ||
        !Number.isSafeInteger(row.amount)
      ) {
        throw Error(
          "Use a verified scope, currency, local date and integer amount.",
        );
      }
      const identity = JSON.stringify([
        row.source,
        row.connection,
        row.account,
        row.id,
      ]);
      if (seen.has(identity))
        throw Error("Resolve duplicate IDs and revisions first.");
      seen.add(identity);
      const scope = JSON.stringify(keys.slice(0, 4));
      if (!groups.has(scope)) groups.set(scope, [[], []]);
      groups.get(scope)[side].push(row);
    }
  }
  const output = new Map();
  for (const [left, right] of groups.values()) {
    // [pending, pending+2] is a symmetric one-day window around pending+1.
    const rows = (items, offset) =>
      items.map(({ day, amount }, line) => ({
        day: dateAt(day, offset),
        amount,
        line: line + 2,
      }));
    const { inspect } = reviewPostings(rows(left, 1), rows(right, 0), 1);
    right.forEach((entry, i) => {
      const { possible, canBeUnpaired } = inspect("ledger", i + 2);
      const ids = possible.map((line) => left[line - 2].id).sort();
      const status = !ids.length
        ? "unmatched"
        : ids.length === 1 && !canBeUnpaired
          ? "candidate"
          : "ambiguous";
      output.set(entry, { status, ids, canBeUnpaired });
    });
  }
  return booked.map((entry) => output.get(entry));
}
