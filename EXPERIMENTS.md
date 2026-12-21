# MyFinance · Experiment archive

[![Build and tests](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml)

MyFinance turns a transaction history into a dated cash-flow plan. See how much take-home pay your goals require, check that rent is covered and practice trades with virtual money.

**[Retry a bank import after a lost reply](https://aryansaini.dev/demo/myfinance/?scenario=after&step=lost)** · The fictional ledger already has nine entries. Retry the same two purchases and check that the count stays at nine. [Try paper trading](https://aryansaini.dev/#try-myfinance).

[View the dashboard](https://aryansaini.dev/work/myfinance/#finance-view) · [PostgreSQL benchmark](docs/REPLAY.md) · [Quick start](#run-locally-with-docker-compose) · [Sync implementation](services/sync/internal/syncer) · [Failure tests](#what-happens-when-a-sync-fails) · [Hosted workspace](hosted) · [Model limits](docs/WORKSPACE.md)

## Can a replay preserve every payment?

I sent **50,000 public Chicago vendor payments through the Go sync service twice**. PostgreSQL retained 50,000 ledger events with zero row mismatches. The sync service exported traces to Tempo. A live Grafana instance found the injected failure, the slow provider call and successful database publications. Chromium verified the saved dashboard.

[Replay and live Grafana](https://github.com/AryanSaini26/MyFinance/actions/runs/50840308617) · [Data, method and limitations](verification/production/README.md) · [Dashboard evidence](verification/production/live.json)

## What happens under load?

Four Go workers published **1,000,000 synthetic transactions across 2,000 connections in 93.896 seconds** in a [PostgreSQL run](https://github.com/AryanSaini26/MyFinance/actions/runs/50891654941/job/157089183135). Validation ran after the timer stopped. I checked every owner and amount and reconstructed posted totals from the ledger. This measures a controlled import on a CI runner.

**[Try 64 simultaneous retries](https://aryansaini.dev/demo/myfinance/#reliability)** · With a lease active and a follow-up already pending, 64 extra submissions left the pending row version unchanged. Two recovery polls produced exactly one follow-up publication. The [test](services/sync/internal/syncer/coalesce_test.go) checks the pending flag and the owner boundary. [See the regression run](https://github.com/AryanSaini26/MyFinance/actions/runs/50891654792/job/157089180908).

Each retry still takes a row lock. When half of 320 requests targeted one slow connection, two fixed callers had the lowest median p99 at **1.59 s** versus **2.15 s** for 16 adaptive callers. Each setting ran three times with four database connections. [All 18 measurements](https://github.com/AryanSaini26/MyFinance/actions/runs/50891654941/job/157089182474) · [Compare the six settings](https://aryansaini.dev/work/myfinance/#measurements).

A [separate replay](https://github.com/AryanSaini26/MyFinance/actions/runs/50893468971) completed 7,200 syncs in 33.41 seconds, with 3,600 unique events, zero errors and no queued work left. The paced two-hour test below uses a different schedule.

[Earlier benchmark and recovery notes](docs/operations.md) · [Grafana dashboard](observability/sync.json)

## Replay historical prices with no account

[Try your own daily price file](https://aryansaini.dev/work/myfinance/#price-file) · [Public check](https://github.com/AryanSaini26/MyFinance/actions/workflows/field-check.yml) · [Report a mismatch or independent run](https://github.com/AryanSaini26/MyFinance/issues/new?template=reproduction.md)

Run `node tools/replay.mjs prices.csv` from this checkout on Node 24. Use an ascending, unquoted CSV with the header `Date,Open,High,Low,Close`, one instrument, ISO dates, positive prices and 3–5,000 sessions. Output contains daily fills, cash and marked equity in cents. The script never places trades or sends the file anywhere.

I replayed 506 [historical AAPL sessions from Plotly](https://github.com/plotly/datasets/blob/0c447c47b757ad74edecab31f0d72f849d2e67c2/finance-charts-apple.csv) from February 2015 through February 2017. After 30 warmup observations the simulator alternated one-share buys and sells at the next open. Each side included five basis points of adverse slippage and a $1 fee. [A separate Python Decimal ledger](tools/verify_market.py) matched all **476** fill prices, balances, positions and daily equity values. This checks accounting on unadjusted historical bars. It excludes dividends, corporate actions, actual brokerage execution and bank-provider traffic.

To reproduce, fork the repository, enable Actions and run **Historical market reconciliation** in your fork. The workflow verifies the input against its Git blob and publishes a JSON receipt. For a local check, download the raw CSV at the pinned link with the original CRLF endings and run `python3 tools/verify_market.py finance-charts-apple.csv` using Python 3.11+ and Node 24.

**What if the oldest request is locked?** Recovery workers use a single PostgreSQL statement to skip locked rows and claim the next due item. The [queue test](services/sync/internal/syncer/recovery_queue_test.go) holds the first row open, checks that the second publishes, then releases the first. It also checks that 20 empty polls leave the concurrency limit unchanged. Under contention, work can finish out of order. A continuously locked item must wait for a later poll.

**What changed in the sync worker?** Reusing a PostgreSQL statement across a batch raised four-worker throughput from **4,602 to 7,432 rows/s**. Per-item p95 fell from **489 to 340 ms**. [See the five paired trials, the slower single-worker throughput and the crash recovery drill](docs/paired-sync.md).

[![A second delivery of a six-dollar purchase leaves the balance unchanged](docs/assets/walkthrough.gif)](https://aryansaini.dev/work/myfinance/#demo)

**Start here** · [Replay a fictional purchase](https://aryansaini.dev/work/myfinance/#demo) or [inspect the process-exit test](services/sync/internal/syncer/lost_ack_test.go). The demo uses a single purchase. The PostgreSQL test adds a refund and restarts the worker.

[![Fictional household overview showing upcoming bills and savings goals](docs/assets/overview.jpg)](https://aryansaini.dev/work/myfinance/#finance-view)

[Spending](docs/assets/spending.jpg) · [Scenario lab](docs/assets/lab.jpg) · [Mobile view](docs/assets/mobile.jpg)

## What if a stock opens below your stop?

[Try the gap drill in your browser](https://aryansaini.dev/work/myfinance/#compare-opens) · [Run the paper desk checks](verification/desk.cjs) · [Inspect the bundle comparison](verification/bundle.json)

**Change the conditions.** In Paper desk, open Market conditions. Set the fill limit to 4 and buy 10 shares. Four fill and six expire. A paired exit keeps the remaining units protected. Try a trading halt or add a half-spread charged on both buys and sells. The test suite checks 3,060 combinations of capacity, halt timing and spread with a separate cash calculation. These are controlled assumptions, not a real order book.

**Dashboard loading.** React defers eight secondary views until needed. In two local production builds, the suite and client runtime with their static JavaScript imports decreased from 198,736 to 170,974 gzip bytes (14%). The suite chunk alone fell from 56,673 to 27,245 compressed bytes. To compare builds run `python verification/bundle.py before/dist/client after/dist/client`. This measures emitted files, excluding lazy chunks, HTML, styles and network effects. It does not measure field load time.

The [paper trading desk](hosted/README.md#replay-an-opening-gap-without-an-account) replays candles one session at a time. Buy ten shares at $100, set a $98 stop and a $104 target, then step through a fictional $90 opening gap. The stop fills at the open even though the price later reaches $108. The loss is $102 including two $1 fees. No brokerage orders are sent.

Toggle **EMA 20** on the candlestick chart to compare the latest close with a slower trend. The dashed line starts at the average of the first 20 closes and uses only prices revealed through the selected day. Switching chart windows preserves the earlier history. Use the arrow keys to check a bar and its change from the prior close. [Calculation and warmup](hosted/lib/chart-study.ts).

The [synthetic replay](hosted/scripts/test-market.mjs) checks 4,970 decisions across 5,000 bars. It reconstructs cash and positions from 4,745 fills, checks limit prices and accounting identities, and rejects invalid visible prices without looking ahead. This measures internal consistency, not market execution quality.

**Rounding regression.** A $10 buy with 5 basis points of slippage costs $10.005 before rounding. Binary floating point previously gave $10.00. Exact decimal arithmetic now yields $10.01, including in the buy-and-hold comparison. Tests compare 30,000 one-cent increments to an integer oracle. A separate 10,164-case sweep covers market, limit, stop and paired exits at two contract sizes, including 240 ambiguous exits.

[Order execution](hosted/lib/execution.ts) · [Candlestick chart](hosted/finance/candle-tape.tsx) · [Replay tests](hosted/scripts/test-market.mjs)

## How many concurrent syncs?

Two workers had a median 186 busy retries versus 648 with four, with similar median p95 completion times (1.427 and 1.429 seconds). Each configuration had nine 320-request bursts across [three runs](https://aryansaini.dev/assets/sync-benchmarks.json). This earlier fixed-worker experiment motivated the controller. It does not measure the controller's own speedup.

The [Go service](services/sync/internal/syncer/pressure.go) persists work before admission. It starts with two active claims per process, halves the limit on contention, failures or two-second claims and grows by one after 16 healthy completions up to four. Excess work stays requested for recovery. Bearer-authenticated GET /sync/stats returns process counters without account identifiers. Watch deferred claims, errors, slow completions, peak concurrency and active claims against the current limit. The pre-admission database write is outside the limit.

[Recovery exercise](verification/restore.py) runs after the CI load test against the disposable PostgreSQL service. It restores a fresh temporary database and compares every public table row, then drops only its generated copy. This is separate from hosted D1 storage.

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
# Set TEST_DATABASE_URL to an empty disposable database with migrations applied.
REQUIRE_INTEGRATION_TESTS=1 go test -race -count=1 -v ./internal/syncer -run '^TestLostAcknowledgement$'
# Expect ACK_LOSS attempts=2 rows=2 net_cents=-475 balance_cents=9525 cursor=complete
```

The additional load run measured **1,973.8 → 4,560.4 records/s (2.31×)** on five paired 10,000-row trials. Median item p95 increased from 289 to 483 ms. [Compare individual trials](https://aryansaini.dev/work/myfinance/?case=trial-3#results). The original three runs below are unchanged.

## Can a slow worker overwrite a newer result?

I paused a provider call inside a separate Go process. A second worker could not take over before the two-minute lease expired. After expiry the second worker committed a $1.25 purchase. The first worker then tried to publish a stale $99 purchase. The database rejected the late writer. [The 121.22-second drill](https://github.com/AryanSaini26/MyFinance/actions/runs/50721082549) ended with one publication and one ledger change. [Run the two-process test](.github/workflows/takeover.yml) · [Inspect the assertions](services/sync/internal/syncer/takeover_test.go).

In a separate [two-hour run](https://aryansaini.dev/assets/soak.txt) one fixture account received 7,200 syncs, one per second. Each of 3,600 IDs arrived twice. The result was 3,600 transactions and no duplicate ledger changes, errors or pending work. Service latency excluding the scheduling interval was 4.23 ms at p95 and 4.47 ms at p99.

## What happens when a provider fails for only some customers?

In a [PostgreSQL 16 recovery drill](https://github.com/AryanSaini26/MyFinance/actions/runs/50707816363), two workers served 100 synthetic bank connections. A fixture provider failed twice for 25 connections. The other 75 synced on the first attempt. Recreating the workers preserved the scheduled retries across both the 15-second and 30-second delays. After **45.36 seconds**, all 100 transactions belonged to the correct users, with 100 ledger changes and no pending leases. The run used the Go race detector.

[Read the failure test](services/sync/internal/syncer/outage_test.go) · [Repeat the drill](.github/workflows/outage.yml) · [Check the completed replay](https://github.com/AryanSaini26/MyFinance/actions/runs/50705152906). The replay schedules one sync per second on a single fixture account. Only the workflow's wall mode measures elapsed endurance. Both experiments use synthetic provider data.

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

### Sustained sync checks

The [replay workflow](.github/workflows/steady.yml) posts a summary of 7,200 synthetic deliveries into a disposable PostgreSQL instance. Every ID appears twice. It requires 3,600 transaction rows, 3,600 economic events, no outstanding leases or claimed connections and p95 under the one-second arrival interval. The fast run compresses idle time. The optional wall mode schedules one delivery per second for two hours. It records twelve heap, goroutine and pool samples. A finite replay cannot establish indefinite uptime or bounded memory under all conditions.

For operational review, compare [fixed-load latency, throughput and retry charts](https://aryansaini.dev/work/myfinance/#results) to the per-run job summaries. A 409 means a sync is deferred or already owned. Retry after the server's interval and check whether the pending request drains. A sustained increase in slow claims or failures calls for inspecting provider availability and pool waits. Avoid replaying customer data in CI. Restore drills compare every public table in a fresh temporary database and preserve the source.
