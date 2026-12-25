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

## Sync recovery and alerts

Run migrations through `009_sync_recovery.sql` before starting the new worker. During a rolling change, drain the old workers first. A cancelled claim returns to the queue without spending a retry. Non-retryable provider errors, a batch outside the recovery limits and the fifth transient failure stop automatic claims. Alert on a persistent positive `myfinance_sync_dead_letter_items` gauge and on a missing metrics scrape. Check the code and timestamp without exporting tokens, payloads or user IDs.

After the underlying problem is fixed, reconnect an institution that requires authorization or request a new sync for the affected item. The user-initiated path clears the hold. Confirm the gauge drops, the next cursor commits and other accounts remain unchanged. Do not reset the cursor to force an ordinary retry.

The protected worker metrics distinguish active connections from retained history.

- `myfinance_sync_dead_letter_items` counts stopped items on active connections. `myfinance_sync_inactive_dead_letter_items` counts retained stops on disconnecting or disconnected connections. Exclude the latter from requeue alerts.
- `myfinance_sync_due_items` counts eligible recovery requests and expired leases. `myfinance_sync_oldest_due_seconds` starts after both the provider delay and any previous lease expire. A growing age across scrapes calls for checking the recovery loop, pool waits and provider status. Both gauges are zero when nothing is due.

Run `go test -race -count=1 -run 'TestRecoveryQueueMetrics|TestSyncObservations' ./cmd/sync` from `services/sync` with a migrated disposable `TEST_DATABASE_URL`. The metrics test uses transaction-local fixtures for expired leases, future retries, disconnects and the empty queue. The [synthetic pilot](sync-pilot.md) exercises direct delivery in its own schema. Its receipt cannot establish the health of any other queue.

## Deployment settings

Use `DATABASE_SSL=verify-full` with a trusted PostgreSQL certificate in the web service. Configure the worker's connection URL separately. Local Compose uses an isolated non-TLS connection. Keep secure cookies on under HTTPS. Moving to host-only cookie names requires a new login. Only set `TRUST_PROXY_IP=true` behind a reverse proxy that replaces `X-Real-IP` and prevents direct access to the origin. Otherwise the source limit is shared across callers. Email limits still apply. Pruning runs in bounded batches on authentication requests.

### Operator retry

Keep `SYNC_OPERATOR_SECRET` unset to disable `POST /ops/requeue`. For private operator access, set a distinct secret of at least 32 characters and authenticate with an HTTP Bearer header. Send a JSON object with `item_id` and `user_id` UUIDs and the positive integer `fence` from the stopped claim. A 202 queues one retry. A 409 means the active item, owner, fence or stopped state did not match. Recheck the record before taking further action. Never put the secret in a URL or client bundle.

### Worker rollout

The Go process uses pgxpool via `database/sql`, limits the pool to ten connections and verifies remote TLS certificates and hostnames. For local Compose only, the database hostname `db` supports `sslmode=disable`. Loopback tests also allow it. Check `GET /healthz` for liveness and `GET /readyz` for database readiness. `GET /health` remains a readiness alias. Readiness times out after three seconds. Use `PORT` to override port 8080.

Drain older workers before applying migration 009. Start one worker, check readiness, watch claim completion and compare queue age, errors and connection counts before scaling up. If rollback is necessary, drain the new image, preserve the stopped-item records and inspect them before restarting older code that does not honor this hold. The additive column can remain in place.

## Architecture decisions

[Storage](adr/001-postgres.md) · [Recovery](adr/002-recovery.md) · [Identity](adr/003-identity.md) · [Capacity](adr/004-capacity.md)
