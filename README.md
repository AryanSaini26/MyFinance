# MyFinance

[![Build and tests](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml)

MyFinance turns a transaction history into a dated cash-flow plan. It answers two questions. How much take-home pay funds every goal? Will the money be in the right account when rent is due?

[View the dashboard](https://aryansaini.aryansaini2626.chatgpt.site/work/myfinance/#finance-view) · [PostgreSQL benchmark](docs/REPLAY.md) · [Quick start](#run-locally-with-docker-compose) · [Sync implementation](services/sync/internal/syncer) · [Failure tests](#what-happens-when-a-sync-fails) · [Hosted workspace](hosted) · [Model limits](docs/WORKSPACE.md)

[![Import throughput rose 2.66× at the cost of higher p95 sync latency](docs/assets/myfinance-results.svg)](https://aryansaini.aryansaini2626.chatgpt.site/work/myfinance/#finance-view)

In a [PostgreSQL 16 benchmark](https://github.com/AryanSaini26/MyFinance/actions/runs/50652140694/job/156295882739), increasing concurrency from one to four workers cut the median time to import 10,000 synthetic transactions from **5.75 s to 2.17 s**. The median per-trial p95 for a 500-record sync rose from **294 ms to 486 ms**, excluding queue time. [Reproduce the five paired trials and correction replay](docs/REPLAY.md).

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
