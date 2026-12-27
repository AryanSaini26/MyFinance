# What changes when the worker claims an idle item in one write?

The [baseline](https://github.com/AryanSaini26/MyFinance/commit/3db7abc20e95b2cd4e67707b64c6806f7ce3b882) queued an idle request and then claimed it in a second database statement. The direct build combines those updates. Both builds retain a durable follow-up for an occupied item.

A first prototype exposed a failure under lock contention. A client could time out and release its connection just before PostgreSQL acquired the row lock. The abandoned statement could still grant a two-minute lease. The direct path now skips locked rows and retries a miss inside an explicit transaction. The client has to receive the result before committing a waiting claim. See [the timeout test](../../services/sync/internal/syncer/reconnect_test.go) and [the two-waiter test](../../services/sync/internal/syncer/direct_claim_test.go).

## Observations

Each cell is a median of six bursts from the [raw output](observations.csv). Completion includes time waiting in each process. Jobs per second uses 320 divided by the slowest completion time in a burst. The reported p99 is a median of six within-burst percentiles.

| Policy | Build | Busy retries | Queue p95 ms | Completion p99 ms | Jobs/s |
| --- | --- | ---: | ---: | ---: | ---: |
| fixed 2 | baseline | 160 | 2171.5 | 2274.3 | 139.7 |
| fixed 2 | direct | 156 | 2112.1 | 2253.5 | 141.0 |
| fixed 16 | baseline | 3519.5 | 4442.6 | 4749.5 | 66.8 |
| fixed 16 | direct | 2454 | 3626.4 | 3921.8 | 80.8 |
| adaptive 16 | baseline | 4783 | 4409.0 | 4763.5 | 67.7 |
| adaptive 16 | direct | 4111 | 4426.3 | 4990.3 | 63.5 |

At 16 fixed callers the median retry count fell 30.3% and median burst p99 fell 17.4%. With adaptive admission at 16 callers, retries fell 14.0% **but median p99 rose 4.8% and estimated throughput fell 6.1%**. The service uses adaptive admission by default. This experiment supports a reduction in retry traffic under contention. It gives no evidence of a production latency improvement.

Two fixed callers gave the shortest completion times for both builds. Keep this as the reference for this skewed fixture. The service keeps its adaptive default because it reduces concurrency after slow calls and provider errors. The synthetic provider here never throttles or fails, so this comparison cannot establish whether removing that protection is safe. Before tuning the controller, measure how often provisional slots are occupied and how much time each owner spends waiting for a pool connection and a row lock.

All 36 measured bursts passed, including all 11,520 job completions. The highest measured burst p99 was 6.171 seconds against a 12-second gate.

## Method and limits

- Go 1.26.12 on Linux amd64 and PostgreSQL 16.16 on loopback. The shared development machine also ran unrelated work. Absolute timings and small differences may change across runs.
- Four consecutive blocks in baseline, direct, direct, baseline order. Each ran the same nine selected bursts from [TestContendedSync](../../services/sync/internal/syncer/contention_test.go), rotating fixed 2, fixed 16 and adaptive 16 callers.
- Two processes shared a four-connection budget. Each burst submitted 320 jobs across eight owners. Half targeted the same item with a simulated 5 ms provider delay. The second 160 jobs redelivered the first 160 transaction IDs. Callers retried busy responses every 2–6 ms, much faster than the HTTP endpoint recommends.
- The same baseline executable repeatedly ran eight-caller bursts in a separate database on the same PostgreSQL instance. 40 competing bursts finished during the experiment.
- Each measured burst required 320 publications, 160 correctly owned transactions, 160 ledger events, no remaining requests or leases, and a p99 within twelve seconds. These are synthetic contention and correctness checks. Real provider, network and user latency remain unmeasured.

## Reproduce

Use Python 3.10 or later and the repository's Go toolchain. Supply two different **disposable** migrated PostgreSQL databases on the same local server. Both fixtures truncate tables. Their URLs must use host `127.0.0.1` and names ending in `_test`. Set `TEST_DATABASE_URL` and `PEER_DATABASE_URL` in the shell. Keep credentials outside tracked files.

From the repository root, run the following commands in a shell with both URLs set.

```bash
set -eu
work="$(mktemp -d)"
base=3db7abc20e95b2cd4e67707b64c6806f7ce3b882
git diff --exit-code "$base" -- services/sync/internal/syncer/contention_test.go
git archive "$base" services/sync | tar -x -C "$work"
(cd "$work/services/sync" && go test -c -o "$work/baseline" ./internal/syncer)
(cd services/sync && go test -c -o "$work/direct" ./internal/syncer)
MF_CLAIMS=disposable python3 verification/claims/compare.py "$work/baseline" "$work/direct" > "$work/output.csv"
python3 verification/claims/compare.py "$work/output.csv"
```

To recompute only the table from the recorded data, run `python3 verification/claims/compare.py verification/claims/observations.csv`.
