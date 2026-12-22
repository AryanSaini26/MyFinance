# What happens after the replacement worker commits?

I tested two failure boundaries. A worker can disappear before an import becomes visible. After recovery, a provider can send those same payments again.

1. Stage one page each for 12 synthetic tenants. Kill each worker during its next fetch. Confirm there are 12 checkpoints and zero published transactions.
2. Restore a database snapshot on a fresh runner. Let the original leases expire normally. Two workers finish the imports with 12 more provider calls, writing 24 transactions and 24 ledger changes.
3. Export that state and restore it again on a third runner. Redeliver both payments for each account. Check owner, amount, cursor, lease generation, canonical IDs and the sequence of each ledger change. The 12 new sync operations must produce **zero additional financial events**.

[Workflow](../../.github/workflows/cold-restore.yml) · [Redelivery check](../../services/sync/internal/syncer/redelivery_test.go)

The local reproduction used three successive PostgreSQL 16.2 clusters on one host. Recovery took 121.337 seconds after starting the replacement pool. All 24 repeated events left the ledger unchanged. The GitHub workflow uses three separate runner jobs and two logical snapshots. This tests recovery from complete snapshots. No continuous replication or automatic regional failover is implied.

## Service objectives for synthetic traffic

I set these targets to detect regressions in the lab. No production availability is inferred.

| Run | Input | Conditions |
| --- | --- | --- |
| Steady | 7,200 sync calls, 3,600 distinct IDs | p99 service time at most 250 ms. No errors or outstanding work. |
| Mixed | 8 deliveries per second, 8 live accounts and 1 crashed worker | p99 scheduled-arrival latency at most 250 ms. Queue p99 at most 125 ms. Recovery within 125 seconds including the two-minute lease. |

The checks require a passing Go test, consistent counts and a full duration. A compressed replay cannot satisfy a wall-clock receipt. Invalid evidence exits 2, a breached target exits 1 and a passing measurement exits 0. The original logs remain available even if the check fails.

Use the [steady](../../.github/workflows/steady.yml) and [mixed](../../.github/workflows/mixed.yml) workflows with wall selected for two-hour measurements. Each needs a separate disposable database. The tests truncate their fixtures. Replay the validation offline with the corresponding log.

~~~sh
python3 verification/soak/test_check.py
python3 verification/soak/check.py wall steady.txt
python3 verification/soak/check.py mixed mixed.txt
~~~

## Two hours on PostgreSQL

[Steady GitHub run](https://github.com/AryanSaini26/MyFinance/actions/runs/51151624023) · [Mixed GitHub run](https://github.com/AryanSaini26/MyFinance/actions/runs/51151628102)

On 22 December 2026 I ran both workloads concurrently on separate GitHub-hosted runners with disposable PostgreSQL 16 databases. Each lasted two hours of wall time. **Both runs cleared their targets.** The workloads use synthetic accounts. The thresholds above were set before measuring these runs.

| Receipt | Calls | Elapsed seconds | p95 ms | p99 ms | Rows | Pending | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| [Steady](steady.txt) | 7,200 | 7200.01 | 4.743 | 5.034 | 3,600 | 0 | Pass |
| [Mixed](mixed.txt) | 57,600 | 7200.03 | 10.234 | 13.810 | 28,801 | 0 | Pass |

Steady measures time in the service. Mixed measures time from scheduled arrival, including any delay before dispatch. In the mixed test the queue delay was 1.070 ms at p99, with a maximum of 31.673 ms. The interrupted import recovered in 120.14 seconds including lease expiry. Its extra payment accounts for the odd row count. The latency percentiles cover the foreground traffic only.

I would compare future runs at the same arrival rate and with the same timing origin. These numbers say nothing about bank outages or capacity under production load.
