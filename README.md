# MyFinance

A personal finance workspace that connects a retry-safe transaction ledger with cash-flow forecasting. Use it to find the minimum monthly take-home pay for a savings target, then check whether the money arrives before each bill is due.

**[Open the current workspace](https://github.com/AryanSaini26/MyFinance/tree/feature/wealth-workspace)** · [Setup and tests](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/README.md) · [Backend design](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/docs/WORKSPACE.md#sync-recovery) · [Pull request #4](https://github.com/AryanSaini26/MyFinance/pull/4)

The current implementation is on `feature/wealth-workspace` while the changes are under review. The default branch preserves the original Express and CSV application.

## Run a local demo

With Node.js 24 and Docker Compose v2 installed, start the full stack in mock mode. No bank account or API keys are required.

```bash
git clone --branch feature/wealth-workspace https://github.com/AryanSaini26/MyFinance.git
cd MyFinance
npm run env:init
docker compose up --build
```

Open [localhost:3000](http://localhost:3000), sign up and connect a simulated institution in **Profile**. Run **Sync** twice. You should see the same two imported transactions. Then open **Goals → Wealth planner**, pin a baseline and try moving rent ahead of payday in **Cash calendar**.

## Engineering guide

| Question | Implementation |
| --- | --- |
| What if a worker dies while importing a bank feed? | The [Go sync service](https://github.com/AryanSaini26/MyFinance/tree/feature/wealth-workspace/services/sync) retries from a committed cursor. PostgreSQL commits transaction changes and cursor advancement together. |
| What if a delayed worker returns after another takes over? | A lease and fencing token prevent stale writes. [Integration tests](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/services/sync/internal/syncer/store_integration_test.go) cover takeover, rollback, pagination changes and pending-to-posted identity. |
| Why did required income change? | The [Next.js workspace](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/docs/WORKSPACE.md) compares saved assumptions, goals and cash timing. [Goal calculations](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/docs/GOAL_PLANNING.md) use cent-level amounts. |

[Verification run](https://github.com/AryanSaini26/MyFinance/actions/runs/50582461940) · [CI configuration](https://github.com/AryanSaini26/MyFinance/blob/feature/wealth-workspace/.github/workflows/ci.yml) · [Earlier v2 implementation](https://github.com/AryanSaini26/MyFinance/tree/feature/myfinance-v2)

The repository supports simulated accounts and Plaid Sandbox. The private hosted edition is maintained separately. Use fictional data for demos. Forecasts are estimates and simulated trades move no money.
