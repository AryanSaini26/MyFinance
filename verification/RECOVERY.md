# Who picks up a sync after a crash?

The [recovery loop](../services/sync/internal/syncer/recovery.go) starts immediately, polls again 25 ms after a publication and backs off on an empty queue to five seconds. It limits busy retries to a one-second interval at the longest and other failures to 15 seconds. The separate scheduler still records due work. Database fences, tenant ordering, the two-minute lease and provider backoff stay intact. Polling an empty database is more frequent than the former 15-second timer. One recovery worker drains sequentially per process.

## Two real process exits

A child exits during fetch with a committed lease, or immediately after committing a successful sync. A successor runs the same recovery loop used by the service. No manual retry, lease adjustment or fixture write follows either crash. On local PostgreSQL 16.2 the pre-commit case became visible in **121.200 s** with one successor write. After commit the result was already visible at the first observation (1 ms) with zero successor writes. Both cases retained one publication, one ledger change and one correctly assigned payment through another 2.5 seconds of polling. These are individual observations measured after child exit. The [stale worker drill](../services/sync/internal/syncer/takeover_test.go) covers a different failure.

## Scheduled arrivals

[24 runs](arrivals.csv) · [Generator and assertions](../services/sync/internal/syncer/arrival_test.go). Four clients and four database connections in one process. Each trial submits 320 requests against eight synthetic connections with a 5 ms provider delay on one hot item. Arrivals follow the clock even if the previous request is unfinished. The second half redelivers the first 160 IDs. FIFO takes the next job. Keyed dispatch takes the oldest job with an idle item. Both use bounded exponential retry delays. Medians of three trials per cell are shown below. Trial order alternated. Timing includes contention on a shared local machine.

| Gap / hot share | Dispatch | p99 from arrival, ms | Max queue wait, ms | Retries per 320 publications | Drain after last arrival, ms |
|---|---|---:|---:|---:|---:|
| 1 ms / 50% | FIFO | 2598 | 2592 | 309 | 2644 |
| 1 ms / 50% | Keyed | 2227 | 2243 | 0 | 2251 |
| 1 ms / 75% | FIFO | 3054 | 3046 | 515 | 3180 |
| 1 ms / 75% | Keyed | 2735 | 2769 | 0 | 2780 |
| 6 ms / 50% | FIFO | 980 | 748 | 304 | 841 |
| 6 ms / 50% | Keyed | 313 | 305 | 0 | 259 |
| 6 ms / 75% | FIFO | 2959 | 2907 | 569 | 2983 |
| 6 ms / 75% | Keyed | 2574 | 2602 | 0 | 2612 |

The per-item dispatcher is a client experiment. It cannot serialize callers on different hosts. Keep the database as the authority. All 7,680 requests produced 3,840 unique events and zero missing, duplicate or misassigned payments. Zero busy retries does not imply low wait time under skew.

## PostgreSQL promotion

[Raw trials](promotion.jsonl) · [Script](promotion.py). Both modes start with 100 acknowledged synthetic effects on a primary and streaming replica. Stop the replica, submit write 101, then immediately stop the primary after observing either the acknowledgment or a blocked synchronous commit. Restart and promote only the replica and verify a new write. Median time from initiating primary shutdown to a new write was 345 ms for local acknowledgment and 326 ms for remote apply across three trials each. The small timing difference is not a speed claim.

Local acknowledgment lost one acknowledged write in each trial. Remote apply blocked that write and lost zero acknowledged writes. A blocked caller may still face an ambiguous outcome. This is a controlled outage with manual fencing on one host and a synthetic table. It excludes detection, routing and rebuilding a replica. The kind script separately checks readiness under service health traffic and rolls back an intentionally broken probe. It does not benchmark application throughput.

## Reproduce safely

Use a disposable test database with migrations applied. Tests reset fixture tables. The promotion script starts its own loopback-only clusters with trust authentication. Use a private throwaway Linux runner as a non-root user, with PostgreSQL 16 tools on PATH. The rollout needs Docker, kind and kubectl and creates a separate ephemeral cluster.

```bash
python3 verification/promotion.py
bash verification/rollout.sh
cd services/sync
MF_AUTO_RESTART=wall MF_ARRIVALS=disposable go test -count=1 -v -timeout 10m -run 'TestAutomaticRestart|TestArrivalPolicies' ./internal/syncer
```
