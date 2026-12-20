# How to reproduce the PostgreSQL replay workload

This is a correctness test with timing output. It exercises the normal Go service, leases, transactions, account constraints, triggers and cursor writes. A deterministic in-process provider replaces the network. Use the **Check 10000 PostgreSQL rows and replay corrections** step in [GitHub Actions](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml) for raw per-item observations tied to an exact commit.

## Run locally

Use an empty, disposable PostgreSQL 16 database with the migrations already applied. The integration harness truncates users and related tables. **Never point TEST_DATABASE_URL at a development or production database containing data you want to keep.** The [development guide](DEVELOPMENT.md#tests-and-ci) covers setup. From the repository root, with the disposable URL exported, run

```bash
cd services/sync
MYFINANCE_SCALE=1 go test -count=1 -v -run '^TestSyncReplayWorkload$' ./internal/syncer
```

## Test design

Each user owns one bank connection. IDs deliberately collide across users. Input amounts are distinct by user and position. Each run uses a four-connection pool. It processes 20 jobs in each phase, first in a serial run, then in a separate four-worker run with a fresh fixture.

| Phase | Provider input | Published records | Expected journal size |
| --- | --- | ---: | ---: |
| Load | 20 items × 5 pages × 100 transactions | 10,000 active | 10,000 |
| Correct | 1,000 modified, 500 removed, 500 unchanged | 9,500 active and 500 soft-deleted | 11,500 |
| Replay | Redeliver the exact correction batch from the next cursor | Same identities and amounts | 11,500 |

The verifier reads the database after each phase and checks ownership, account, external ID, signed integer cents, deletion flags, canonical IDs, published cursors and released leases. Missing or extra rows, incorrect counts and duplicate journal events fail CI. Separate [integration cases](../services/sync/internal/syncer/store_integration_test.go) inject cursor write failure, stale workers and mid-pagination mutation.

## Reading the logs

- `samples_us` reports all 20 service durations in item order. p50 and p95 use nearest ranks 10 and 19. One sample runs from the call to Sync through its return, excluding queue time before a worker picks it up.
- `records_per_sec` divides input records by wall time for the phase. Replay counts redelivered records even when no new state is created. User setup and the verification scan are outside the timer.
- The per-phase samples use one shared CI runner. The two runs are ordered and may see different caches. These are synthetic observations with no service-level guarantee. Use repeated controlled trials before making a speedup claim. No timing threshold gates a merge.
