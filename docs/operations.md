# What did a million rows change?

[Measured run](https://github.com/AryanSaini26/MyFinance/actions/runs/50830382556) · [New checks](../.github/workflows/operations.yml) · [18 observations](admission.json)

Four concurrent workers imported 500 records per connection for 2,000 synthetic connections. Publication took 149.178 seconds on a GitHub-hosted runner with PostgreSQL 16. Setup and the subsequent verification were outside that timer. SQL checked ownership, account, item, signed cents, cursors and outstanding work, then independently rebuilt the per-user, per-currency totals of posted transactions from retained ledger events. The workload recorded 2,000 publications and 1,000,000 rows. Use the workflow's 12-minute budget as a coarse regression alarm. Hardware and storage vary between runs.

## When more concurrency hurt

Each row is the median of three 320-request bursts. Half of requests hit a slow connection. All configurations shared a pool budget of four database connections. One worker used a single process, the rest used two. Latency includes queuing within each process. The throughput estimate divides 320 by the slower local completion time. It excludes process startup.

| Callers | p50 ms | p95 ms | p99 ms | Busy retries | Estimated jobs/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 1521 | 2721 | 2818 | 0 | 113 |
| 2 | 985 | 1843 | 1915 | 191 | 166 |
| 4 | 1504 | 2649 | 2726 | 619 | 117 |
| 8 | 951 | 1935 | 2007 | 1641 | 156 |
| 16 | 1682 | 2708 | 2793 | 3092 | 113 |
| 16 with adaptive admission | 1696 | 3044 | 3373 | 4317 | 94 |

Use two callers for this skewed fixture. In this baseline, every immediate client retry rewrote durable intent. A limit on claims alone cannot absorb repeated submissions. Each run checks ownership and duplicate delivery and enforces a 12-second p99 budget. The bulk test exercises a different access pattern.

## Repeated submissions during a lease

An owner-scoped row lock orders each trigger against claims. The first trigger during a live lease sets a pending bit. Repeated triggers leave that bit and its original queue time in place, then return busy before admission. A due request without a live lease can still be claimed. An explicit sync keeps its existing ability to restart failed work, while background recovery respects backoff.

Run `go test -race -count=1 -v ./internal/syncer -run TestCoalesce` from `services/sync` with TEST_DATABASE_URL pointing to a **disposable migrated test database**. The fixture truncates test tables. Check the row version across 64 concurrent submissions, ownership, a single follow-up publication and retry after a failure. A row lock can still generate WAL. This tests row churn and correctness. Remeasure latency before comparing against the historical latency numbers above.

## Failure and recovery

- Prioritize the least recently served tenant in the durable recovery queue, then the oldest due item. A 20-to-1 backlog must give both tenants a turn in the first two successful polls. Parallel claims can observe the same snapshot, so this is best-effort fairness. The aggregation scans tenant history and should be profiled before expanding the tenant count.
- The mixed drill delivered 1,200 requests while a worker was stopped. The stale lease recovered in 120.14 seconds. The partial outage drill recovered all 100 connections after 45.455 seconds.
- The restore job uses an isolated PostgreSQL cluster seeded from the fairness fixture. It takes a physical base backup, writes a named restore point, applies an unwanted change and replays WAL to the restore point. The two original rows and witness survived. Startup through verification took 1.355 seconds, excluding backup and archiving. This is a small drill, not a production recovery objective.
- The optional projection in verification/rebuild.sql uses a committed sequence cutoff in a quiescent fixture. It covers retained activity, excluding pending and removed records. It cannot restore hard-deleted accounts or starting bank balances. Use physical backups for those. Sequence allocation order across transactions can differ from commit order.

## Tracing

Set OTEL_EXPORTER_OTLP_TRACES_ENDPOINT on the Go sync process to a trusted collector's OTLP/HTTP traces URL, for example `http://localhost:4318/v1/traces`. Leave it unset to disable exports. Configure the collector to send traces to Tempo. In Grafana import [sync.json](../observability/sync.json) and select that Tempo data source. Inspect the root span and its claim, provider and publication spans. The exporter uses fixed names with no customer fields. Delivery is best effort with four concurrent slots and a two-second timeout. It does not persist failed deliveries.

Run **Recovery and scale gates** on a fork to reproduce. Every run builds disposable databases. The integration tests truncate fixtures. Never point these jobs at an existing personal or shared database.
