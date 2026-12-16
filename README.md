# MyFinance

**How do you sync a bank feed twice without counting transactions twice?** MyFinance is a personal budgeting project that explores transaction ingestion, categorization and recovery after an interrupted sync.

## [Explore MyFinance v2](https://github.com/AryanSaini26/MyFinance/tree/feature/myfinance-v2)

The current implementation lives on the **`feature/myfinance-v2`** branch. Start there for setup instructions and the full application. It uses a local simulator or Plaid Sandbox with sample data.

| Layer | What to inspect |
| --- | --- |
| Next.js and TypeScript | [Dashboard and API](https://github.com/AryanSaini26/MyFinance/tree/feature/myfinance-v2/apps/web) for browsing transactions, reviewing categories and tracking budgets |
| Go and PostgreSQL | [Sync service](https://github.com/AryanSaini26/MyFinance/tree/feature/myfinance-v2/services/sync) for paginated updates, retries and atomic cursor writes |
| Verification | [7 integration tests](https://github.com/AryanSaini26/MyFinance/blob/feature/myfinance-v2/services/sync/internal/syncer/store_integration_test.go) covering replay, rollback, concurrent requests and transaction changes |

### A failure worth testing

If a page of transactions is written but saving the cursor fails, the next sync could process that page again. The integration suite checks that the failed write rolls back and that replaying a sync keeps the ledger consistent.

[Architecture](https://github.com/AryanSaini26/MyFinance/blob/feature/myfinance-v2/docs/ARCHITECTURE.md) · [Verification record](https://github.com/AryanSaini26/MyFinance/blob/feature/myfinance-v2/docs/VERIFICATION.md) · [Engineering decisions](https://github.com/AryanSaini26/MyFinance/blob/feature/myfinance-v2/docs/ENGINEERING_DECISIONS.md)

## Original version

This branch preserves the earlier Express and CSV implementation for historical context. Use the v2 branch above for the current setup. No real bank credentials or live funds are needed.
