# MyFinance

[![Build and tests](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml)

MyFinance turns a transaction history into a dated cash-flow plan. It answers two questions. How much take-home pay funds every goal? Will the money be in the right account when rent is due?

[View the dashboard](https://aryansaini.dev/work/myfinance/#finance-view) · [PostgreSQL benchmark](docs/REPLAY.md) · [Quick start](#run-locally-with-docker-compose) · [Sync implementation](services/sync/internal/syncer) · [Failure tests](#what-happens-when-a-sync-fails) · [Hosted workspace](hosted) · [Model limits](docs/WORKSPACE.md)

[![A second delivery of a six-dollar purchase leaves the balance unchanged](docs/assets/walkthrough.gif)](https://aryansaini.dev/work/myfinance/#demo)

**Start here** · [Replay a fictional purchase](https://aryansaini.dev/work/myfinance/#demo) or [inspect the process-exit test](services/sync/internal/syncer/lost_ack_test.go). The demo uses a single purchase. The PostgreSQL test adds a refund and restarts the worker.

[![Fictional household overview showing upcoming bills and savings goals](docs/assets/overview.jpg)](https://aryansaini.dev/work/myfinance/#finance-view)

[Spending](docs/assets/spending.jpg) · [Scenario lab](docs/assets/lab.jpg) · [Mobile view](docs/assets/mobile.jpg)

## What if the worker exits after committing?

I stopped a worker after its sync returned but before acknowledgement, started a new process and redelivered the same two IDs. The purchase (−$6.00) and refund (+$1.25) took a $100.00 reference balance to **$95.25**. After redelivery it was still $95.25. Both original ledger identities, signed amounts and the completed cursor survived. Two successful syncs left two publication records and just **two ledger rows**. This tests redelivery, not an exactly-once delivery guarantee.

[CI and Docker run](https://github.com/AryanSaini26/MyFinance/actions/runs/50680349313/job/156384267651) · [Workload observations](docs/replay-redelivery.json)

| Environment | Second sync | Restart through test process exit |
|---|---:|---:|
| CI runner | 17.63 ms | 1.030 s |
| Docker | 18.98 ms | 1.034 s |

One sample each with the race detector. Process timings include the test harness and runtime shutdown delay. They are not production recovery estimates. To reproduce, use the same **disposable, migrated** PostgreSQL database as [CI](.github/workflows/ci.yml). The test fixture truncates data. Never supply a personal or shared database.

```bash
cd services/sync
REQUIRE_INTEGRATION_TESTS=1 go test -race -count=1 -v ./internal/syncer -run '^TestLostAcknowledgement

Four workers delivered **2.45× the bulk throughput** of one at the median across three recorded CI runs. Each run used five paired trials of 10,000 synthetic transactions. Individual syncs took longer at p95 in all three runs. In a separate skewed workload, **11,520 requests across 36 bursts reconciled to 5,760 unique events**. [Inspect the three runs](https://aryansaini.dev/assets/sync-benchmarks.json).

| Recorded run | 1 worker | 4 workers | Batch speedup | Per-sync p95, 1 → 4 |
|---|---:|---:|---:|---:|
| [First](docs/contention.json) | 1,489.3/s | 3,861.0/s | 2.59× | 342 → 574 ms |
| [Repeat on main](docs/contention-repeat.json) | 2,357.5/s | 5,785.8/s | 2.45× | 219 → 355 ms |
| [Third run](https://github.com/AryanSaini26/MyFinance/actions/runs/50662204667/job/156327296974) | 2,541.4/s | 5,804.9/s | 2.28× | 231 → 373 ms |

The [repeat](https://github.com/AryanSaini26/MyFinance/actions/runs/50661222943/job/156324232012) measured 1,802 / 1,346 / 1,366 / 1,419 ms p95 completion for 1 / 2 / 4 / 8 workers under skew. It also reconciled all 3,840 requests without error. We keep these three fixed runs for comparison. Later CI executions check correctness independently.

### First run in detail

A [PostgreSQL 16 run](https://github.com/AryanSaini26/MyFinance/actions/runs/50659580784/job/156319128250) compared one and four workers with four database connections. Five paired trials each imported 10,000 synthetic transactions. Median throughput rose **2.59×**, from 1,489 to 3,861 records/s. Batch duration fell from 6.71 s to 2.59 s, but the median p95 for an individual 500-record sync rose from 342 to 574 ms before counting queue time.

A separate test sent half the requests to one slow bank connection. Every burst repeated the original transaction IDs. All **3,840 requests** reconciled to **1,920 unique events**, including after 7,421 busy retries. Four workers had the lowest median p95 for end-to-end completion. Eight spent more time retrying.

| Workers | Queue p95 | Completion p95 | Busy retries per burst |
|---:|---:|---:|---:|
| 1 | 2,549 ms | 2,554 ms | 0 |
| 2 | 1,781 ms | 1,792 ms | 175 |
| 4 | 1,721 ms | 1,731 ms | 629 |
| 8 | 1,872 ms | 1,912 ms | 1,719 |

Medians of three synthetic bursts of 320 requests per setting, Go race detector enabled. [Raw results](docs/contention.json) · [Reproduction and limitations](docs/REPLAY.md) · [Lease and retry tests](services/sync/internal/syncer/contention_test.go)

## Try a fictional household

In the [hosted workspace](hosted), open **Fictional demo** or visit `/demo`. Play six bank updates across 90 days. Watch a card hold settle, a statement correction release the forecast and a duplicate delivery leave the totals unchanged. Use **Plan & stress** to combine a pay gap, moving costs and market losses. **Portfolio** separates deposits from gains. The scenario stays in memory and uses no bank or market credentials.

[Replay model](hosted/lib/household.ts) · [Reconciliation rules](hosted/lib/close.ts) · [Regression tests](hosted/scripts/test-household.mjs) · [Browser checks](verification/demo.cjs)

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

## Keep a plan current

- **Docker Compose**. To queue due mock or Sandbox connections in the background, set `SYNC_POLL_MINUTES=60` in your ignored `.env` and recreate the sync service. In the wealth planner, select **Follow bank activity** to refresh the current draft every minute while visible. Include the partial month to see current mock data.
- **Hosted workspace**. Open **Bank sync → Try example → Match transfer → Link plan**. Select **Sync example** to see a pending charge settle, a duplicate disappear and a rent correction change the forecast. The example runs in memory. A private CAD ledger can keep its plan linked across refreshes. See [automatic imports and limits](hosted/README.md).

## What happens when a sync fails?

The Go worker claims a time-limited lease in PostgreSQL, reads the committed cursor and fetches provider pages outside the database transaction. Before publishing, it locks the relevant rows and rechecks the owner, starting cursor, lease and fencing token. Ledger changes and the cursor commit together.

| Failure                                        | Required behavior                                                                 | Evidence                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Provider changes history mid-pagination        | Discard the partial batch and restart from the original cursor                    | [Go pagination tests](services/sync/internal/syncer/store_integration_test.go)      |
| A delayed worker returns after takeover        | Reject its stale write                                                            | [Lease takeover test](services/sync/internal/syncer/store_integration_test.go)      |
| Saving a new cursor fails                      | Roll back the transaction changes as well                                         | [PostgreSQL rollback test](services/sync/internal/syncer/store_integration_test.go) |
| A pending charge posts under a new ID          | Retain transaction identity and manual categorization                             | [Settlement and correction tests](hosted/scripts/test-bank.mjs)                     |
| The hosted sync worker dies after a page write | Hide partial data, resume from a durable checkpoint and publish one settled entry | [Process-kill test](hosted/scripts/test-sync-crash.mjs)                             |

The Go service encrypts nonterminal pages and resumes them after worker loss. Stale, invalid or mutated batches restart from the last published cursor. See the [worker process recovery test](services/sync/internal/syncer/checkpoint_test.go). The hosted Worker persists a staged page between requests. Each runtime has its own storage, authentication and deployment lifecycle.

### Verify 10,000 transactions against PostgreSQL

The [replay workload](services/sync/internal/syncer/replay_scale_test.go) imports 500 rows for each of 20 synthetic users. It then sends 1,000 corrections, 500 removals and 500 unchanged records, followed by identical redelivery. The test compares every row and verifies that the audit event count stays at 11,500. CI runs five pairs with one and four workers in alternating order. Open the Actions summary for median throughput and tail latency, or download `postgres-replay` for all 600 item timings. [Reproduce the run and interpret the timings](docs/REPLAY.md).

## Repository map

| Path                                       | Purpose                                                                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [apps/web](apps/web)                       | Next.js, TypeScript, account access, budgets and the wealth planner                                                                                              |
| [services/sync](services/sync)             | Go ingestion, bounded retries, worker recovery and risk simulations                                                                                              |
| [database/migrations](database/migrations) | PostgreSQL constraints, ownership, version history and transaction state                                                                                         |
| [hosted](hosted)                           | Worker and D1 edition with the forecast preview, CAD bank files, statement reconciliation, IEX data and indicative options                                       |
| [verification](verification)               | Offline fixtures and an independent Python Decimal model                                                                                                         |
| [docs](docs)                               | [Architecture](docs/ARCHITECTURE.md), [engineering decisions](docs/ENGINEERING_DECISIONS.md), [security](docs/SECURITY.md) and [release checks](docs/RELEASE.md) |

## Reproduce the evidence

```bash
npm ci
npm test
node scripts/build-offline.cjs verification/MyFinance_Workspace.html
node verification/verify.cjs
python3 verification/oracle.py
npm run test:docker
```

The fixed-seed Decimal check compares 500 plans against the TypeScript solver. The [risk comparison](scripts/check-risk.cjs) checks the Go HTTP result against the browser model. The [hosted benchmark](hosted/scripts/bench-recovery.mjs) checks 20,000 paired simulation paths before reporting timings. The [workflow](.github/workflows/ci.yml) also exercises PostgreSQL migrations, integration tests, Go race detection, browser flows and container builds.

## Scope

Use fictional data for local demos. The Go stack supports mock institutions and Plaid Sandbox. The hosted edition supports CAD file imports and has an optional, separately configured Plaid adapter with visible-tab checks. The hosted deployment is private. A GitHub merge does not publish it or share its data. Paper market tools simulate outcomes and submit no brokerage orders. Estimates depend on the selected assumptions and available data.

# Expect ACK_LOSS attempts=2 rows=2 net_cents=-475 balance_cents=9525 cursor=complete
```

The additional load run measured **1,973.8 → 4,560.4 records/s (2.31×)** on five paired 10,000-row trials. Median item p95 increased from 289 to 483 ms. The original three runs below are unchanged.

## When more workers help

Four workers delivered **2.45× the bulk throughput** of one at the median across three recorded CI runs. Each run used five paired trials of 10,000 synthetic transactions. Individual syncs took longer at p95 in all three runs. In a separate skewed workload, **11,520 requests across 36 bursts reconciled to 5,760 unique events**. [Inspect the three runs](https://aryansaini.dev/assets/sync-benchmarks.json).

| Recorded run | 1 worker | 4 workers | Batch speedup | Per-sync p95, 1 → 4 |
|---|---:|---:|---:|---:|
| [First](docs/contention.json) | 1,489.3/s | 3,861.0/s | 2.59× | 342 → 574 ms |
| [Repeat on main](docs/contention-repeat.json) | 2,357.5/s | 5,785.8/s | 2.45× | 219 → 355 ms |
| [Third run](https://github.com/AryanSaini26/MyFinance/actions/runs/50662204667/job/156327296974) | 2,541.4/s | 5,804.9/s | 2.28× | 231 → 373 ms |

The [repeat](https://github.com/AryanSaini26/MyFinance/actions/runs/50661222943/job/156324232012) measured 1,802 / 1,346 / 1,366 / 1,419 ms p95 completion for 1 / 2 / 4 / 8 workers under skew. It also reconciled all 3,840 requests without error. We keep these three fixed runs for comparison. Later CI executions check correctness independently.

### First run in detail

A [PostgreSQL 16 run](https://github.com/AryanSaini26/MyFinance/actions/runs/50659580784/job/156319128250) compared one and four workers with four database connections. Five paired trials each imported 10,000 synthetic transactions. Median throughput rose **2.59×**, from 1,489 to 3,861 records/s. Batch duration fell from 6.71 s to 2.59 s, but the median p95 for an individual 500-record sync rose from 342 to 574 ms before counting queue time.

A separate test sent half the requests to one slow bank connection. Every burst repeated the original transaction IDs. All **3,840 requests** reconciled to **1,920 unique events**, including after 7,421 busy retries. Four workers had the lowest median p95 for end-to-end completion. Eight spent more time retrying.

| Workers | Queue p95 | Completion p95 | Busy retries per burst |
|---:|---:|---:|---:|
| 1 | 2,549 ms | 2,554 ms | 0 |
| 2 | 1,781 ms | 1,792 ms | 175 |
| 4 | 1,721 ms | 1,731 ms | 629 |
| 8 | 1,872 ms | 1,912 ms | 1,719 |

Medians of three synthetic bursts of 320 requests per setting, Go race detector enabled. [Raw results](docs/contention.json) · [Reproduction and limitations](docs/REPLAY.md) · [Lease and retry tests](services/sync/internal/syncer/contention_test.go)

## Try a fictional household

In the [hosted workspace](hosted), open **Fictional demo** or visit `/demo`. Play six bank updates across 90 days. Watch a card hold settle, a statement correction release the forecast and a duplicate delivery leave the totals unchanged. Use **Plan & stress** to combine a pay gap, moving costs and market losses. **Portfolio** separates deposits from gains. The scenario stays in memory and uses no bank or market credentials.

[Replay model](hosted/lib/household.ts) · [Reconciliation rules](hosted/lib/close.ts) · [Regression tests](hosted/scripts/test-household.mjs) · [Browser checks](verification/demo.cjs)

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

## Keep a plan current

- **Docker Compose**. To queue due mock or Sandbox connections in the background, set `SYNC_POLL_MINUTES=60` in your ignored `.env` and recreate the sync service. In the wealth planner, select **Follow bank activity** to refresh the current draft every minute while visible. Include the partial month to see current mock data.
- **Hosted workspace**. Open **Bank sync → Try example → Match transfer → Link plan**. Select **Sync example** to see a pending charge settle, a duplicate disappear and a rent correction change the forecast. The example runs in memory. A private CAD ledger can keep its plan linked across refreshes. See [automatic imports and limits](hosted/README.md).

## What happens when a sync fails?

The Go worker claims a time-limited lease in PostgreSQL, reads the committed cursor and fetches provider pages outside the database transaction. Before publishing, it locks the relevant rows and rechecks the owner, starting cursor, lease and fencing token. Ledger changes and the cursor commit together.

| Failure                                        | Required behavior                                                                 | Evidence                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Provider changes history mid-pagination        | Discard the partial batch and restart from the original cursor                    | [Go pagination tests](services/sync/internal/syncer/store_integration_test.go)      |
| A delayed worker returns after takeover        | Reject its stale write                                                            | [Lease takeover test](services/sync/internal/syncer/store_integration_test.go)      |
| Saving a new cursor fails                      | Roll back the transaction changes as well                                         | [PostgreSQL rollback test](services/sync/internal/syncer/store_integration_test.go) |
| A pending charge posts under a new ID          | Retain transaction identity and manual categorization                             | [Settlement and correction tests](hosted/scripts/test-bank.mjs)                     |
| The hosted sync worker dies after a page write | Hide partial data, resume from a durable checkpoint and publish one settled entry | [Process-kill test](hosted/scripts/test-sync-crash.mjs)                             |

The Go service encrypts nonterminal pages and resumes them after worker loss. Stale, invalid or mutated batches restart from the last published cursor. See the [worker process recovery test](services/sync/internal/syncer/checkpoint_test.go). The hosted Worker persists a staged page between requests. Each runtime has its own storage, authentication and deployment lifecycle.

### Verify 10,000 transactions against PostgreSQL

The [replay workload](services/sync/internal/syncer/replay_scale_test.go) imports 500 rows for each of 20 synthetic users. It then sends 1,000 corrections, 500 removals and 500 unchanged records, followed by identical redelivery. The test compares every row and verifies that the audit event count stays at 11,500. CI runs five pairs with one and four workers in alternating order. Open the Actions summary for median throughput and tail latency, or download `postgres-replay` for all 600 item timings. [Reproduce the run and interpret the timings](docs/REPLAY.md).

## Repository map

| Path                                       | Purpose                                                                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [apps/web](apps/web)                       | Next.js, TypeScript, account access, budgets and the wealth planner                                                                                              |
| [services/sync](services/sync)             | Go ingestion, bounded retries, worker recovery and risk simulations                                                                                              |
| [database/migrations](database/migrations) | PostgreSQL constraints, ownership, version history and transaction state                                                                                         |
| [hosted](hosted)                           | Worker and D1 edition with the forecast preview, CAD bank files, statement reconciliation, IEX data and indicative options                                       |
| [verification](verification)               | Offline fixtures and an independent Python Decimal model                                                                                                         |
| [docs](docs)                               | [Architecture](docs/ARCHITECTURE.md), [engineering decisions](docs/ENGINEERING_DECISIONS.md), [security](docs/SECURITY.md) and [release checks](docs/RELEASE.md) |

## Reproduce the evidence

```bash
npm ci
npm test
node scripts/build-offline.cjs verification/MyFinance_Workspace.html
node verification/verify.cjs
python3 verification/oracle.py
npm run test:docker
```

The fixed-seed Decimal check compares 500 plans against the TypeScript solver. The [risk comparison](scripts/check-risk.cjs) checks the Go HTTP result against the browser model. The [hosted benchmark](hosted/scripts/bench-recovery.mjs) checks 20,000 paired simulation paths before reporting timings. The [workflow](.github/workflows/ci.yml) also exercises PostgreSQL migrations, integration tests, Go race detection, browser flows and container builds.

## Scope

Use fictional data for local demos. The Go stack supports mock institutions and Plaid Sandbox. The hosted edition supports CAD file imports and has an optional, separately configured Plaid adapter with visible-tab checks. The hosted deployment is private. A GitHub merge does not publish it or share its data. Paper market tools simulate outcomes and submit no brokerage orders. Estimates depend on the selected assumptions and available data.
