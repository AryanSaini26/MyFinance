# Can one slow connection delay everyone else?

I kept shared dispatch experimental. I wanted at least 20% lower p99 for unaffected traffic at every skew, at most 5% lower balanced throughput, and no ledger or cursor errors. Two skew levels cleared that latency bar. **At 95% skew the other requests got slower in every pair**, even with zero contention retries. With only 16 unaffected requests per run, p95 and p99 are both the maximum in that group. The measurements cannot establish why it lost.

| Hot share | Other requests per trial | Local p99 ms | Shared p99 ms | Local req/s | Shared req/s |
|---|---:|---:|---:|---:|---:|
| 0% | 319 | 211.4 | 169.9 | 609.03 | 700.41 |
| 50% | 160 | 117.2 | 20.3 | 170.48 | 183.49 |
| 75% | 80 | 127.2 | 18.0 | 101.07 | 119.17 |
| 95% | 16 | 14.2 | 25.2 | 92.26 | 100.36 |

Medians of three matched runs each. [Raw data](results.csv) includes all 24 runs, time from scheduled arrival through acknowledgement, nearest-rank p95 and p99, global percentiles, longest dispatch wait, peak pending requests, busy retries, throughput and approximate database load. The latter is the change in pg_stat_database transactions including rollbacks and sampling overhead. Counters may lag. Timings are from a shared Linux test host running PostgreSQL 16.2.

Two independent Go processes each run up to two concurrent calls with a pool of two database connections. The local baseline assigns requests by parity to two separate keyed queues, each taking the oldest eligible request. The shared queue dispatches across both processes, caps outstanding work at 320, permits one in-flight sync per connection and cycles through ready connections. This changes both routing and scheduling. It requires a single dispatcher. PostgreSQL still owns publication and fencing. Losing the dispatcher would require replaying outstanding deliveries from a durable source.

Each trial schedules 320 requests 1 ms apart, including a second delivery of each ID. The first request stalls for 80 ms and each hot fetch adds 5 ms. The 0% case uses seven ordinary connections. We exclude the stalled request and the hot connection from the other-request metric. Order alternates by trial. Across 3,840 deliveries per policy, busy retries fell from **1,278 to zero**. Every run checked 160 unique IDs, owners and amounts, 160 ledger events, 320 publications, eight final cursors and cleared leases. The worst shared global p99 was 3.89 seconds. [Worker and workload](../../services/sync/internal/syncer/fair_test.go) · [Queue](../../services/sync/internal/syncer/fair.go)

Separate [crash observations](recovery.txt) used the existing recovery worker. On exit after claim a successor wrote once after 121.393 s. On exit after publication the successor wrote nothing. A separate lost-reply test replayed two events with the original identities and net amount. These are controlled worker exits outside the latency trials.

Run from the repository root with Go, Python and a freshly migrated disposable test database. **This truncates test data.** The script prints the temporary trace location and preserves failures.

~~~sh
bash verification/fair/run.sh
~~~

To rescore without PostgreSQL, run `python3 verification/fair/report.py`.

## Repeat under shared host load

[Another 24 trials](repeat.csv) used the same two-process protocol while other jobs were running. Baseline contention retries varied from 1,278 in the first study to 2,045 in this one. The shared queue recorded zero in both. At 95% skew, median p99 for the 16 other requests fell from 39.5 to 19.6 ms in this run, reversing the first result. With no hot connection the median went from 615.6 to 743.4 ms. These timings depend on host load and scheduling. The queue stays experimental. Recompute this set with python3 verification/fair/report.py verification/fair/repeat.csv.
