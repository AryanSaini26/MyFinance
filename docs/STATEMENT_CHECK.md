# Can the statement end at the right number and still be wrong?

[Open Statement check](https://myfinance.aryansaini.dev/#reconcile). Use the three fictional examples without signing in.

| Example | What to look for | Why |
| --- | --- | --- |
| Missing transfer | Row 3, calculated close C$1,175.00, stated close C$1,125.00 | C$1,000 + C$200 − C$25 leaves a C$50 difference. The file alone cannot tell us why. |
| Complete file | Every available balance agrees | The extra C$50 transfer reduces cash even though moving money between accounts is excluded from spending. |
| Offsetting errors | Closing difference C$0, first mismatch on row 3 | The two debits of C$40 and C$35 add up to C$75. The first debit implies C$1,160 while the file reports C$1,150. |

## Browser check

The [parser](../verification/practice/public/myfinance/bank-file.mjs) produces signed integer cents per currency. A separate [calculation](../verification/practice/public/myfinance/reconciliation.mjs) compares an opening plus all posted credits minus all posted debits to the closing balance. Enter the balances immediately before and after the covered period. Pending entries are excluded. Missing status means posted. Do not combine accounts. Use practice data only.

The check runs across the file, including refunds and transfers, before monthly spending filters or FX conversion. The same check is available in the guest CSV preview under **Check opening and closing balances**. Only selected expenses can be posted to the guest plan. The statement check cannot change the budget.

For oldest-first files, start at the opening amount and compare after each posting. For newest-first files, reverse the rows as a group. After a mismatch, restart from the supplied balance so one error does not make every subsequent row look wrong. Row numbers refer to the source lines. We assume that a file with a clear date direction orders same-day postings consistently with that direction. Mixed date direction and multiple entries all on a single day permit only an aggregate check. Missing checkpoints limit what the result can establish.

A zero difference establishes an arithmetic equality. Two omissions may cancel out, a file may have the wrong range, or a supplied checkpoint may itself be wrong. The example highlights where to investigate. It cannot identify a missing transaction with certainty.

CSV data stays in the tab. **Download check** exports a JSON summary in integer cents with daily activity, user-entered balances and the first mismatch. It omits the file name, account identifiers, descriptions and full row trace. Treat it as private. See [supported layouts](../verification/practice#compare-a-bank-csv-in-a-guest-budget).

## Private Go service

[POST /reconcile](../services/sync/cmd/sync/reconcile.go) accepts a service bearer credential. Only a trusted caller may supply a user ID, derived from its own authenticated session. The public demo never calls this route or sends it files. The service reads an existing account using one parameterized PostgreSQL statement, which gives ownership, currency and totals a common snapshot. It writes nothing. No migration is required.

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

The request covers one account, CAD or USD, and at most 366 inclusive calendar days. Amounts use integer cents. Credits and debits are positive magnitudes. The result includes count, credits, debits, net, computed close, signed difference (computed minus supplied), matched and ascending daily totals on activity dates. Removed and pending entries do not count. An empty period carries the opening balance through. The database has no external bank running balances, so `matched` only compares the close. An empty result or a match cannot certify a statement.

Invalid input returns 400, missing credentials 401, an unknown or unowned account 404, inconsistent currency 409 and unsupported numeric ranges 422. Values outside the exact integer range shared with JavaScript fail closed. The database query has a five-second deadline.

## Repeat the checks

From the repository root, run the JS examples, then use a disposable **local** PostgreSQL database with the migrations applied and a name ending in `_test`. Set `TEST_DATABASE_URL` and `DATABASE_URL` to this database. Set `SYNC_SERVICE_SECRET` to a throwaway value shared with the worker. The [CI workflow](../.github/workflows/ci.yml) shows the complete environment and start command. Never point verification at a personal account.

```sh
node verification/practice/scripts/test-reconciliation.mjs
(cd services/sync && go test -race ./cmd/sync)
# With the local test worker listening on 127.0.0.1:18080
node scripts/check-reconciliation.mjs
# With Playwright and Chromium installed
(cd verification/practice && python scripts/reconcile-ui.py)
```

The [comparison](../scripts/check-reconciliation.mjs) generates two 5,000-row synthetic files with signed and split amounts, opposite date orders, separate accounts and currencies, and 616 pending rows. Two additional database-only removals must disappear. It compares 64 periods per currency including leap day, a full leap year, a pending-only day and an empty date. Of 128 outcomes, 64 match, 32 are one cent above, and 32 one cent below. The overlapping periods exercise 5,552 daily balances. These are deterministic test comparisons, not a sample of real users or independent bank statements.
