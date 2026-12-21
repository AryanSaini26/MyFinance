# MyFinance

[![Build and tests](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml)

MyFinance turns a transaction history into a dated cash-flow plan. See how much take-home pay your goals require, check that rent is covered and practice trades with virtual money.

**[Retry a bank import after a lost reply](https://aryansaini.dev/demo/myfinance/?scenario=after&step=lost)** · The fictional ledger already has nine entries. Retry the same two purchases and check that the count stays at nine. [Try paper trading](https://aryansaini.dev/#try-myfinance).

**4,602 → 7,432 rows/s** · Reusing prepared statements raised median import throughput 61.5% in five paired four-worker trials with 10,000 synthetic rows per load. Per-item p95 fell from 489 to 340 ms. [Paired study and single-worker tradeoff](docs/paired-sync.md)

**[Explore recovery under load](https://aryansaini.dev/demo/myfinance/#experiment)** · A process exited with an active lease. The [recovery worker](services/sync/internal/syncer/recovery.go) picked it up automatically after 121.2 seconds. An exit after commit required zero additional writes. [Crash tests, 24 arrival trials and replica promotion](verification/RECOVERY.md)

```bash
# PostgreSQL 16 tools on a disposable Linux runner
python3 verification/promotion.py
```

## Run locally with Docker Compose

Install Node.js 24 and Docker Compose v2. The default demo uses simulated bank data and needs no provider credentials.

```bash
git clone https://github.com/AryanSaini26/MyFinance.git
cd MyFinance
npm run env:init
docker compose up --build
```

Open [localhost:3000](http://localhost:3000), create a local account and try these cases.

1. **Replay an import.** In **Profile**, connect a simulated institution and sync twice. Check that **Transactions** still has two imported rows. Change a category and sync again to see whether your edit survives.
2. **Move rent before payday.** In **Goals → Wealth planner**, pin the budget and change a due date in **Cash calendar**. A positive monthly surplus can still leave a shortfall on rent day. Save a version and compare it in **History**.

For a browser-only demo, run `npm ci` and `node scripts/build-offline.cjs`, then open `MyFinance_Workspace.html`. See [development, configuration and troubleshooting](docs/DEVELOPMENT.md).

[All experiments and limits](EXPERIMENTS.md) · [Dashboard](https://aryansaini.dev/work/myfinance/#finance-view) · [Hosted workspace](hosted) · [Replay 50,000 public payments](verification/production/README.md)
