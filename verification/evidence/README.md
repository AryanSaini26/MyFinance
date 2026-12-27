# How quickly did 19 of 20 feeds finish?

**In all five local pairs, four Go workers reduced p95 waiting and completion time while increasing p95 time inside a sync.** On the initial load the median completion p95 fell from 4.108 s to 1.979 s. The worker count changed while the PostgreSQL connection pool stayed at four.

Recompute the table offline from [600 feed timings](replay.json) using Python 3 from the repository root.

```sh
python3 verification/evidence/verify.py
```

Each cell is the median of five batch p95s, in milliseconds. Each batch queues 20 feeds together. For each feed, add its queue and sync durations in microseconds, then sort all 20 sums and take the 19th. Adding the separate p95 values could combine two different feeds. Completion ends when that feed returns from sync. It excludes subsequent reconciliation.

| Phase | Workers | Queue | Sync | Completion |
| --- | ---: | ---: | ---: | ---: |
| load | 1 | 3,925.276 | 320.524 | 4,108.270 |
| load | 4 | 1,596.496 | 553.008 | 1,978.728 |
| correct | 1 | 860.671 | 61.023 | 903.678 |
| correct | 4 | 240.285 | 84.026 | 304.878 |
| replay | 1 | 516.151 | 37.603 | 547.403 |
| replay | 4 | 195.670 | 61.763 | 231.784 |

## What ran

Go 1.26.12 reported nine logical CPUs. PostgreSQL 16.16 ran locally. An independent connection sampled database activity. Each pair alternated which worker count ran first. The [synthetic provider](https://github.com/AryanSaini26/MyFinance/blob/46a61a6d9a23899939817c707ba9c7d20646236b/services/sync/internal/syncer/replay_scale_test.go) made no external requests.

1. Load five pages of 100 transactions per feed, for 10,000 rows.
2. Update 50, remove 25 and resend 25 unchanged transactions per feed.
3. Repeat the same correction. The ledger must remain at 11,500 events.

The ten runs processed 140,000 input operations including repeats. All 30 phase checks reported zero mismatches. Go reconciled ownership, signed cents, removal state, identifiers, cursors, lease release and event counts against PostgreSQL. The offline script checks the captured outcomes and timings. Repeating those database checks requires a fresh run.

These timings describe a single local environment. They are separate from the [historical CI latency and million-row studies](../production/latency.md). They do not establish a production service target or the best worker count for other loads.

## Source and repeatability

The local report had no CI run or commit stamp. Its 30 records were cross-checked against the Go log before retaining the two timing arrays in feed order, phase, worker count, input count, wall time and mismatch count. The matching revision [46a61a6](https://github.com/AryanSaini26/MyFinance/tree/46a61a6d9a23899939817c707ba9c7d20646236b) was identified by comparing file contents. All 66 files matched across `services/sync`, `database`, the [reporter](https://github.com/AryanSaini26/MyFinance/blob/46a61a6d9a23899939817c707ba9c7d20646236b/verification/replay_report.py), migration runner and its database helper. The verifier can check this subset in a clean checkout with LF line endings.

```sh
git worktree add --detach ../myfinance-measured 46a61a6d9a23899939817c707ba9c7d20646236b
python3 verification/evidence/verify.py --source ../myfinance-measured
```

For a fresh measurement use Node 24, Go 1.26 and an **empty, disposable PostgreSQL 16 database**. The integration fixture truncates tables. Set `TEST_DATABASE_URL` to that disposable database only. Run outside GitHub Actions to avoid the separate recovery drill.

```sh
cd ../myfinance-measured
npm ci
export TEST_DATABASE_URL
DATABASE_URL="${TEST_DATABASE_URL:?disposable database required}" npm run db:migrate
MYFINANCE_SCALE=1 python3 verification/replay_report.py /tmp/myfinance-replay.json
```

The reporter prints each pair and the aggregate tables. Expect timings to vary with hardware and concurrent activity.
