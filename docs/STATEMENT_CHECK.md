# Can the statement end at the right number and still be wrong?

[Open Statement check](https://myfinance.aryansaini.dev/#reconcile). Use the four fictional examples without signing in.

| Example | What to look for | Why |
| --- | --- | --- |
| Missing transfer | Row 3, calculated close C$1,175.00, stated close C$1,125.00 | C$1,000 + C$200 − C$25 leaves a C$50 difference. The file alone cannot tell us why. |
| Complete file | Every available balance agrees | The extra C$50 transfer reduces cash even though moving money between accounts is excluded from spending. |
| Offsetting errors | Closing difference C$0, first mismatch on row 3 | The two debits of C$40 and C$35 add up to C$75. The first debit implies C$1,160 while the file reports C$1,150. |
| Same-day purchases | Both files have the same closing balance, daily net, total debits and row count | The statement has C$5 and C$20. The ledger has C$12.50 twice. Matching each occurrence separately catches both unmatched amounts. |

## Browser check

The [parser](../verification/practice/public/myfinance/bank-file.mjs) produces signed integer cents per currency. A separate [calculation](../verification/practice/public/myfinance/reconciliation.mjs) compares an opening plus all posted credits minus all posted debits to the closing balance. Enter the balances immediately before and after the covered period. Pending entries are excluded. Missing status means posted. Do not combine accounts. Use practice data only.

The check runs across the file, including refunds and transfers, before monthly spending filters or FX conversion. The same check is available in the guest CSV preview under **Check opening and closing balances**. Only selected expenses can be posted to the guest plan. The statement check cannot change the budget.

For oldest-first files, start at the opening amount and compare after each posting. For newest-first files, reverse the rows as a group. After a mismatch, restart from the supplied balance so one error does not make every subsequent row look wrong. Row numbers refer to the source lines. We assume that a file with a clear date direction orders same-day postings consistently with that direction. Mixed date direction and multiple entries all on a single day permit only an aggregate check. Missing checkpoints limit what the result can establish.

A zero difference establishes an arithmetic equality. Two omissions may cancel out, a file may have the wrong range, or a supplied checkpoint may itself be wrong. The example highlights where to investigate. It cannot identify a missing transaction with certainty.

CSV data stays in the tab. **Download statement only** exports a JSON summary in integer cents with daily activity, user-entered balances and the first mismatch. It omits the file name, account identifiers, descriptions and full row trace. Treat it as private. See [supported layouts](../verification/practice#compare-a-bank-csv-in-a-guest-budget).

### Two files

Choose **Open CSV**, then **Compare with a second CSV**. Supply two independent exports for the same account, period and currency. The browser counts each occurrence of a signed amount on each posting date, subtracts matching occurrences and lists dates with unmatched entries. This avoids treating two legitimate equal purchases as one. It also catches cases where equal totals hide different amounts. Reordered entries on the same day do not change these counts. Merchant identity, shifted posting dates and the reason for a discrepancy remain unresolved. When exported account IDs or explicit account types disagree, the comparison stops. Missing, masked and unclear account IDs require manual confirmation before comparing amounts. The JSON export is marked `scope: "statement-only"`. It covers the first statement alone, even when the other file contradicts it.

### Try a revised statement

In **Same-day purchases**, mark May 7 **Unresolved**. Choose **Try revised statement**. The new amounts are C$11 and C$14. The total is still C$25, but the case reopens. Mark it **Correction needed**, then **Restore original**. The first decision is still there. Undo affects the selected date and version only.

This demonstration and uploaded guest files use temporary, local review notes. Replacing a ledger with the same explicit account ID preserves the decisions for unchanged days. The comparison key includes the currency, day and sorted pairs of signed amounts and occurrence counts for both files. It includes matching postings too. Replacing the primary file, leaving the view or changing the ledger to a new or unclear account clears the uploaded pair's decisions. The files remain read-only. A standalone closing discrepancy or running-balance mismatch also has its own local review when there is no posting difference to inspect.

## Self-hosted dashboard

On **Transactions**, select an account and a statement with just that account’s currency. The [dashboard](../apps/web/src/original/dashboard/integration/account-check.tsx) parses the file locally. Review the suggested dates. Extend them to cover the entire statement period, including days when the bank lists no activity. Enter both balances and choose **Compare balances**.

The [Next.js handler](../apps/web/src/lib/routes/reconcile.ts) accepts only account ID, inclusive dates, currency and the two balances. It authenticates the session, checks the account and calls Go with the session user. It rejects extra fields, including raw CSV and client-supplied user IDs. The panel compares daily counts, credits and debits. It also checks a fingerprint of sorted signed amounts for each day. Two C$12.50 purchases now differ from C$5 plus C$20 even though both totals agree. The transaction descriptions and amounts in the CSV stay in the tab. A missing transaction is counted on its own date rather than on every later date whose balance it shifts. Edits discard the previous result. Comparison never changes transactions.

### Decisions and undo

The private dashboard walks the decisions by date. A mismatch in a running balance can be reviewed even when daily postings match. Closing discrepancies have their own case at the end of the queue. **Posting delay** records a timing hypothesis. **Unresolved** records that evidence is insufficient. **Correction needed** flags follow-up. These are annotations. Always recheck the underlying records before changing a balance.

A [versioned comparison](../apps/web/src/lib/statement-evidence.ts) covers the selected account, period, currency, date, the statement’s available account identifier, signed amounts with repeats and any failed running checkpoints. Reordering purchases alone preserves a decision. A new split or a corrected ledger opens the affected day again and shows the previous decision as history. A separate closing case covers the full period and entered balances. Its revisions and undo chain are independent, even when the last day also has changed postings.

The [review endpoint](../apps/web/src/lib/routes/statement-review.ts) receives comparison fingerprints, scope, account and date. Fingerprints are sensitive metadata. Each read and edit checks the selected ledger scope again. A changed ledger returns HTTP 409 and requires a fresh comparison. Writes also take a short account lock and check operation IDs and revision numbers. Retrying the same operation returns the current decision. Undo appends a revision and cannot undo another date’s label. Deleting the account cascades to its reviews.

Migrations 010 and 011 retain the append-only review history and separate the new detailed comparisons from legacy decisions. Legacy aggregate-only labels never automatically classify a new detailed comparison. Account identity and merchant identity still require manual checks. Even when amounts match, the check cannot identify a particular merchant or prove that the user selected the right account.

## Private Go service

[POST /reconcile](../services/sync/cmd/sync/reconcile.go) accepts a service bearer credential. Only a trusted caller may supply a user ID, derived from its own authenticated session. The public demo never calls this route or sends it files. The service reads an existing account using one parameterized PostgreSQL statement, which gives ownership, currency and totals a common snapshot. It writes nothing. The dashboard opts into per-day posting evidence by sending `compare_postings: true` to Go. It requires migration 011. Upgrade the database, then Go, then the dashboard. Existing aggregate-only callers keep the original response shape.

```json
{
  "user_id": "11111111-1111-4111-8111-111111111111",
  "account_id": "22222222-2222-4222-8222-222222222222",
  "from": "2024-02-01",
  "to": "2024-02-29",
  "currency": "CAD",
  "opening": 100000,
  "closing": 112500
}
```

The request covers one account, CAD or USD, and at most 366 inclusive calendar days. Amounts use integer cents. Credits and debits are positive magnitudes. The result includes count, credits, debits, net, computed close, signed difference (computed minus supplied), matched and ascending daily counts, gross credits, gross debits, net amounts and balances on activity dates. Removed and pending entries do not count. An empty period carries the opening balance through. For detailed comparisons, `postingVersions` maps each active date to a SHA-256 digest of the scoped signed cents. Empty periods need no fingerprints. The database has no external bank running balances, so `matched` only compares the close. An empty result or a match cannot certify a statement.

Invalid input returns 400, missing credentials 401, an unknown or unowned account 404, inconsistent currency 409 and unsupported numeric ranges 422. Values outside the exact integer range shared with JavaScript fail closed. The database query has a five-second deadline.

## Repeat the checks

From the repository root, run the JS examples, then use a disposable **local** PostgreSQL database with the migrations applied and a name ending in `_test`. Set `TEST_DATABASE_URL` and `DATABASE_URL` to this database. Set `SYNC_SERVICE_SECRET` to a throwaway value shared with the worker. The [CI workflow](../.github/workflows/ci.yml) shows the complete environment and start command. Never point verification at a personal account.

```sh
node verification/practice/scripts/test-reconciliation.mjs
(cd services/sync && go test -race ./cmd/sync)
# With the local test worker listening on 127.0.0.1:18080
node scripts/check-reconciliation.mjs
# With the test worker stopped, after npm run build, Playwright starts both services
npx playwright test tests/e2e/reconcile.spec.ts
# With Playwright and Chromium installed
(cd verification/practice && python scripts/reconcile-ui.py)
```

The [comparison](../scripts/check-reconciliation.mjs) generates two 5,000-row synthetic files with signed and split amounts, opposite date orders, separate accounts and currencies, and 616 pending rows. Two additional database-only removals must disappear. It compares 64 periods per currency including leap day, a full leap year, a pending-only day and an empty date. Of 128 outcomes, 64 match, 32 are one cent above, and 32 one cent below. The overlapping periods exercise 5,552 daily balances and cross-check each signed-amount fingerprint. These are deterministic test comparisons, not a sample of real users or independent bank statements.
