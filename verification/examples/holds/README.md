# Which hold became a posted charge?

Run `node verification/examples/holds/check.mjs` from the repository root. No bank files or dependencies are needed. This is a read-only experiment on fictional data. It returns candidates, never a replacement instruction.

Two CAD 12.50 debits appear as holds on December 10 and 11. A debit posts on the 11th. Which hold should disappear? With a posting delay of zero to two days, either hold can explain the booking. A nearest-date rule could consume the second hold. If another debit then posts on the 13th, only the second hold can explain it. Retaining both candidates until the second snapshot preserves both possible matches.

The example reuses the posting-window matcher. It keeps all partners possible in a maximum matching and checks whether a booking can be unmatched in another equally large solution. One candidate by itself can still be ambiguous if two bookings compete for the same hold. Even a forced match depends on the chosen rules. A hold can expire and a separate debit can have the same amount.

Use already normalized, verified scopes and institution-local calendar dates. Partition by source, connection, account and currency before comparing signed amounts. Remove linked replacements and handle duplicate snapshots, revisions and cancellations before this step. The two-day window is a test assumption. Changed amounts and longer delays remain unmatched. This experiment does not implement a bank feed or settle any transactions.

[Share a synthetic counterexample](https://github.com/AryanSaini26/MyFinance/issues/new?template=reproduction.md). Please omit personal names, real transactions, identifiers and screenshots.
