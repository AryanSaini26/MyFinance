# How to reproduce the PostgreSQL replay workload

This is a correctness test with timing output. It exercises the normal Go service, leases, transactions, account constraints, triggers and cursor writes. A deterministic in-process provider replaces the network. Use the **Check 10000 PostgreSQL rows and replay corrections** step in [GitHub Actions](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml) for raw per-item observations tied to an exact commit.

## Run locally

Use an empty, disposable PostgreSQL 16 database with the migrations already applied. The integration harness truncates users and related tables. **Never point TEST_DATABASE_URL at a development or production database containing data you want to keep.** The [development guide](DEVELOPMENT.md#tests-and-ci) covers setup. From the repository root, with the disposable URL exported, run

```bash
python3 verification/test_replay_report.py
MYFINANCE_SCALE=1 python3 verification/replay_report.py /tmp/replay.json
```

## Test design

Each user owns one bank connection. IDs deliberately collide across users. Input amounts are distinct by user and position. Each run uses a four-connection pool. It processes 20 jobs in each phase, once with one worker and once with four workers on fresh fixtures. Across five pairs, the first configuration alternates between one and four workers.

| Phase | Provider input | Published records | Expected journal size |
| --- | --- | ---: | ---: |
| Load | 20 items × 5 pages × 100 transactions | 10,000 active | 10,000 |
| Correct | 1,000 modified, 500 removed, 500 unchanged | 9,500 active and 500 soft-deleted | 11,500 |
| Replay | Redeliver the exact correction batch from the next cursor | Same identities and amounts | 11,500 |

The verifier reads the database after each phase and checks ownership, account, external ID, signed integer cents, deletion flags, canonical IDs, published cursors and released leases. Missing or extra rows, incorrect counts and duplicate journal events fail CI. Separate [integration cases](../services/sync/internal/syncer/store_integration_test.go) inject cursor write failure, stale workers and mid-pagination mutation.

## Reading the logs

- `samples_us` reports all 20 service durations in item order. p50 and p95 use nearest ranks 10 and 19. One sample runs from the call to Sync through its return, excluding queue time before a worker picks it up.
- `records_per_sec` divides input records by wall time for the phase. Replay counts redelivered records even when no new state is created. User setup and the verification scan are outside the timer.
- The per-phase samples use one shared CI runner. The [report generator](../verification/replay_report.py) checks the phase order, input counts, sample size, nearest ranks, reconciliation result and throughput arithmetic before publishing. The job summary shows medians across five trials, including the median of five per-trial p95s. The `postgres-replay` artifact retains the raw 600 item durations, phase metrics and commit for 30 days. Compare the two load medians within the same run. Shared runner noise and cache effects remain. This is a synthetic workload with no timing threshold or service-level guarantee.

## Competing workers

With the same disposable PostgreSQL instance, run the integration package from
`services/sync` with `go test -race -v -count=1 -run 'TestContendedSync|TestExpiredWorkerCannotPublish|TestWorkerProcessResume' ./internal/syncer`.
Tests truncate the fixture tables. Never target a personal ledger.

Three bursts per configuration cover one, two, four and eight workers. Each burst
queues 320 requests across eight bank connections. Half target the same deliberately
slow connection. Two child processes compete at every concurrency above one.
A single worker uses one child. All configurations share a limit of four database
connections in total. The second 160 jobs reuse the original transaction IDs.

Each process starts its queue clock after the start barrier. The nearest-rank p95
covers time before first dispatch and, separately, total time including retries.
The test rejects missing IDs, incorrect owners or amounts, duplicate events,
missing publications and unreleased leases. This is a finite burst test with an
artificial provider delay, not an estimate of sustained production capacity.
The recovery clock begins after forced lease expiry and excludes outage detection.
