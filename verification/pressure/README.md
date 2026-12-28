# Where did the sync tail go?

The [direct-claim experiment](../claims/README.md) cut retries while adaptive p99 got 4.8% worse. Fewer retries alone did not explain how long callers waited. This follow-up isolates one source of contention with the adaptive policy unchanged.

## A burst of duplicate requests

Half of 320 jobs target one item. An admitted caller may claim its lease. Other callers must still record that another sync was requested. In [the previous implementation](https://github.com/AryanSaini26/MyFinance/commit/82b45443bb4344e78830e9c6843f0f91989d55ed), every one of those callers competed for a database connection to set the same pending bit.

The [new implementation](../../services/sync/internal/syncer/intent.go) lets callers denied admission share that write **only until the writer acquires a connection**. A group requires the same controller, database pool, exact item and exact owner. The writer removes the group before issuing SQL. Later arrivals need their own database check because a claim could have consumed the first request. The existing SQL still checks ownership and active status under the row lock. A controller limits outstanding groups by its admission limit at insertion. Overflow takes the independent path.

Followers wait for the database result. They can cancel independently, see write failures, and retry the write independently if their writer was canceled. A successful pending write still returns busy. No lease, token, cursor or provider response is shared. See the [cancellation, failure, ownership and late-arrival tests](../../services/sync/internal/syncer/intent_test.go).

## Instrumented comparison

[Raw observations](observations.csv) give six bursts per cell. Each cell is the median of the burst measurements, including the within-burst p99s. A uses the earlier store with the same new instrumentation. B groups pending writes. Quiet p99 combines the seven owners outside the hot item.

| Mode | Build | Joined | Pool waits | Pool wait s | Retries | p99 ms | Quiet p99 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| adaptive | A | 0 | 4464.5 | 14.26 | 3662 | 2665.0 | 2606.5 |
| adaptive | B | 1376.5 | 2168.5 | 3.70 | 3472 | 2267.3 | 2145.5 |
| throttled | A | 0 | 4431.5 | 17.88 | 3699 | 3203.4 | 3159.1 |
| throttled | B | 1152.5 | 2243.5 | 4.44 | 3401 | 2335.8 | 2211.6 |

Across all 12 adjacent A/B pairs the grouped variant had fewer pool waits, less cumulative pool waiting and a lower completion p99. The median burst p99 fell 14.9% under ordinary adaptive admission and 27.1% with synthetic throttles. The corresponding pool wait counts fell 51.4% and 49.4%. All 7,680 jobs completed. The highest burst p99 was 4.041 seconds against a 12-second gate.

**Most of the measured tail preceded the first attempt.** At baseline the median share of p99 spent in the client queue was 95.3% and 95.2% respectively. In ordinary bursts the median number of deferrals for an already reserved item was 2,903, compared with 125 for capacity. Duplicate calls competed for the same small pool while jobs waited in the client. The results support reducing that competition. They cannot establish what caused a change on a different run or how much time was spent waiting for PostgreSQL row locks.

There was a cost. For the particular job at p99, median time in earlier attempts and retry delays rose from 101 to 189 ms ordinarily and 141 to 189 ms with throttles. The selected job differs across bursts. Its median initial queue time fell from 2.581 to 1.996 s and 2.878 to 1.871 s respectively. Component medians need not add to the median p99.

### How to read the measurements

- [The profile](../../services/sync/internal/syncer/pressure_profile_test.go) starts all jobs together with 16 callers in one process. Two independent controllers have two pool connections each. The hot owner has 5 ms of simulated provider delay. The second 160 transaction IDs repeat the first 160. Busy retries every 2–6 ms deliberately stress the worker much harder than its public HTTP retry guidance.
- The throttled variant injects a typed provider 429 once on 16 quiet-owner jobs per burst. The worker really waits for a synthetic 100 ms retry delay. That duration is an internal test value. Separate loopback HTTP tests exercise integer `Retry-After` headers of 1 and 60 seconds with a test sleeper, including durable deferral of a long retry. All 192 injected throttles were counted.
- Each burst requires 320 publications, 160 correctly owned transactions with the expected amount, 160 ledger changes, zero pending requests or leases, and released admission and pool resources. Build order was ABBA, BAAB, ABBA. The baseline ran 21 competing eight-caller bursts on another database on the same PostgreSQL instance.
- `queue_us`, `retry_us`, `claim_us`, `provider_us` and `publish_us` partition the job at nearest-rank p99. They measure time before its first attempt, failed attempts plus backoff, successful attempt through pre-provider setup, first provider entry through final provider exit, then completion. Pool wait time sums across all callers and overlaps these phases. It can exceed elapsed time. `db_busy` is the residual busy count after controller deferrals.
- Local Go 1.26.12 on Linux amd64 with PostgreSQL 16.16. Shared development hardware, fixed arrival order and a synthetic provider limit generalization. These results do not predict production request latency.


## Two-process check

The [existing harness](../claims/compare.py) ran two separate processes sharing a four-connection budget. [All 36 bursts](processes.csv) passed with 11,520 measured job completions, 41 competing bursts and a worst measured p99 of 5.712 s. The historical labels `baseline` and `direct` here mean the entire earlier worker and the entire updated worker. Both already use direct claims.

| Policy | Build | Busy retries | Queue p95 ms | Completion p99 ms | Jobs/s |
| --- | --- | ---: | ---: | ---: | ---: |
| fixed 2 | baseline | 142 | 2266.6 | 2355.3 | 135.1 |
| fixed 2 | direct | 149.5 | 2276.4 | 2377.5 | 133.6 |
| fixed 16 | baseline | 2505 | 3838.7 | 4142.7 | 76.6 |
| fixed 16 | direct | 2512 | 3972.5 | 4410.6 | 71.7 |
| adaptive 16 | baseline | 4162.5 | 4976.2 | 5595.6 | 56.8 |
| adaptive 16 | direct | 3486 | 2910.1 | 3181.7 | 99.4 |

With 16 adaptive callers the median burst p99 fell 43.1% and retries changed by -16.3%. The fixed controls bypass the adaptive controller and therefore never group writes. Their p99s still changed by +0.9% at two callers and +6.5% at 16. Those differences show the variability on a shared host. Two fixed callers remain a useful reference for this particular skew. Neither the admission limits nor the retry policy changed.

## Operational signals

The authenticated worker `GET /metrics` now exports aggregate counts. There are no owner, item or request identifiers in labels. Compare counter increases over the same interval and account for process restarts.

| Signal | Interpretation |
| --- | --- |
| `myfinance_db_waits_total` and `myfinance_db_wait_seconds_total` | Connection pool waits and cumulative duration across this worker's database users. Divide the duration increase by the wait count increase for mean time per wait when the count increases. |
| `myfinance_sync_admission_limit`, `myfinance_sync_active`, `myfinance_sync_reserved` | Adaptive ceiling, active work and provisional SQL decisions. |
| `myfinance_sync_deferred_total` | A pending reservation for the same item takes precedence over a capacity conflict. Capacity includes recovery deferrals. |
| `myfinance_sync_waiting_writes` and `myfinance_sync_intent_joins_total` | Open groups and cumulative followers. Cancellations mean a join need not save a write. |
| `myfinance_sync_throttles_total` | Provider 429 responses, including those recovered within a successful sync. |

Check rising throttles before increasing concurrency. If same-item deferrals rise with pool waits, look for duplicate triggers. If capacity deferrals dominate while throttles stay flat, measure publication time and lock waits separately before changing limits.

The synthetic pilot has no adaptive controller and omits the controller series. The authenticated `GET /sync/stats` exposes the worker's counters and current state as JSON.

## Reproduce

The recorded build B is [62198c5](https://github.com/AryanSaini26/MyFinance/tree/62198c57bc67f485fc9eb0b9537ee35d0a6c826b). Use that revision for both runners to isolate the change as measured. A subsequent fix separates claim and provider trace spans. These comparisons use caller timestamps independent of trace exports.

From the repository root, verify the committed tables without connecting to a database.

```bash
python3 -B -m unittest discover -s verification/pressure
python3 verification/pressure/compare.py verification/pressure/observations.csv
python3 verification/claims/compare.py verification/pressure/processes.csv
```

For fresh measurements use Python 3.10+, the repository Go toolchain, and a checkout containing the baseline commit. Export `TEST_DATABASE_URL` and `PEER_DATABASE_URL` for **two different disposable migrated databases** on one local PostgreSQL server. Both workloads truncate tables. Use `127.0.0.1`, the same port, names ending in `_test`, and either an empty query or `sslmode=disable`. Keep credentials outside tracked files.

```bash
set -eu
work="$(mktemp -d)"
MF_PRESSURE_PROFILE=disposable python3 verification/pressure/compare.py > "$work/profile.csv"
python3 verification/pressure/compare.py "$work/profile.csv"

base=82b45443bb4344e78830e9c6843f0f91989d55ed
git diff --exit-code "$base" -- services/sync/internal/syncer/contention_test.go
git archive "$base" services/sync | tar -x -C "$work"
(cd "$work/services/sync" && go test -c -o "$work/before" ./internal/syncer)
(cd services/sync && go test -c -o "$work/after" ./internal/syncer)
MF_CLAIMS=disposable python3 verification/claims/compare.py "$work/before" "$work/after" > "$work/processes.csv"
python3 verification/claims/compare.py "$work/processes.csv"
```

The profile swaps only the baseline store file into a temporary copy of the current package. The process comparison instead builds both entire packages. Run from the revision that recorded these tables to avoid later changes to either comparison.

## Design references

- Go explains [the effect of limiting database connections](https://go.dev/doc/database/manage-connections) and defines the cumulative [pool wait counters](https://pkg.go.dev/database/sql#DBStats).
- PostgreSQL describes [locking reads and the limits of SKIP LOCKED for general reads](https://www.postgresql.org/docs/16/sql-select.html#SQL-FOR-UPDATE-SHARE).
- The HTTP specifications define [429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) and [the delay formats for Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3).
