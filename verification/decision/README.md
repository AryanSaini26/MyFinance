# Decision Replay

A current balance cannot explain what a person saw last week. A purchase moved from November 30 to December 2 disappears from November, while one moved from December 1 to December 2 never counted. Even identical amounts and correction timestamps cannot distinguish them without the prior effective date.

## Try it

In the PostgreSQL app open **Goals → Data health → Decision Replay**. Pick a month and spending limit. Save, add a backdated purchase, then load recent reports and compare. Select an earlier end revision to reconstruct an intermediate result. Excluding a group changes the local scenario only. The [public example](https://aryansaini.dev/demo/myfinance/#replay) uses [three synthetic outputs](demo.json) from the database test. It never accesses a visitor's account. The separate hosted D1 workspace does not record this PostgreSQL history.

## Contract and failure boundaries

- The authenticated web route accepts POST /api/ledger/replay. Save with action, a fresh UUID id, month (YYYY-MM), currency (CAD or USD), optional category and a positive integer limit in cents. Retry the same body and id after a lost reply. Changed settings with that id conflict. List with action list (latest 30). Compare with action compare, id and optional integer to. Only the server supplies the owner to the internal worker.
- Policy posted-expenses-v1 counts settled negative amounts for the calendar month in the chosen currency. The override takes priority over the predicted category. Linked transfers, transfer categories, removed rows, pending charges and credits including standalone refunds contribute zero. A downward price correction reduces gross spending. Equality is within budget. This does not calculate net cash flow.
- Apply migration 006 before deploying either binary. An opening report evaluates the existing ledger and saves its total and revision in one statement snapshot. No pre-migration history is inferred. MVCC keeps uncommitted events out. A locked per-user head serializes writers. A transaction-local random token accompanies the numeric PostgreSQL transaction ID so the first update after a logical restore cannot accidentally reuse an old revision. The regression test forces an ID collision and then writes inside a savepoint. A multi-row transaction publishes once and retains the first and last state of each row. Different tenants have separate heads. Keep network calls outside the write transaction. Retry whole aborted transactions on contention.
- Compare under a repeatable-read snapshot. Sum the difference between after and before contributions. Only evaluate threshold crossings at commit boundaries. Connect both endpoints by row, canonical and transfer IDs. Components can span several revisions. A decisive component is one whose removal alone restores the original verdict when the final verdict changed. Several or none can qualify. This is arithmetic attribution, not a claim about intent.
- Request bodies are bounded. Two comparisons or saves per worker can run concurrently with a ten-second database deadline. Over 20,000 post-save row changes, including unrelated rows, returns 422 instead of a partial answer. Select an earlier revision. Totals and sums of absolute deltas must fit the exact JS integer range. The public demo contains no account identifiers.
- History includes amounts, dates, account IDs and categories, even after a row is removed. Deleting a user cascades through all three tables. Before real account use, define retention, backups and erasure for disconnects, monitor head-lock waits, test large household purges and measure tail latency under sustained load. Roll back the app first and keep the trigger active. Disabling it creates a history gap and requires invalidating affected reports. Do not present this as audited bank infrastructure.

## Reproduce

Use a fresh, disposable PostgreSQL 16 test database whose name ends in _test. Export DATABASE_URL and TEST_DATABASE_URL to that same database. The Go integration suite truncates fixtures. The benchmark briefly disables the trigger in a transaction which it rolls back. Never run either on a shared database.

```sh
npm ci
npm run db:migrate
(cd services/sync && go test -race -count=1 -run 'TestDecision|TestSnapshots|TestLinked' ./...)
MF_DECISION=disposable node verification/decision/measure.mjs > samples.local.jsonl
python3 verification/decision/summary.py
```

Python 3 generates 100 seeded histories of 100 revisions each. It recomputes gross spending from full copies. The Go test checks every prefix for the total, sum of group deltas and first crossing. Separate fixtures cover linked replacements, transfer invalidation, equality, rollback, a hidden uncommitted insert, an idempotent retry, cross-tenant lookup, date corrections, transient crossings, deletion and purge. TestDecision also checks demo.json byte for byte. Regenerate that fixture only with MF_EXPORT_DEMO=1 on that test.

## Paired database experiment

These are **SQL total queries** on one local PostgreSQL instance with synthetic CAD 1 debits. The control reads every change. The other query starts with an already computed total and reads the last 100 changes. Both check against the known total. They exclude checkpoint creation, Go grouping, HTTP, browser rendering and real provider latency. The simplified append-only query is deliberately separate from the general policy evaluator. Five measured waves per reader count after warmup, alternating order. Milliseconds measured by Node including pool wait. Nearest-rank p95 is descriptive, particularly with five samples. [Raw samples](samples.jsonl) include all 420 measured reads. The summary script reads the checked-in file.

| Prior rows | Readers | Full median | Full p95 | Saved median | Saved p95 |
|---:|---:|---:|---:|---:|---:|
| 10000 | 1 | 9.68 | 18.40 | 0.70 | 1.24 |
| 10000 | 4 | 6.23 | 7.38 | 0.76 | 2.60 |
| 10000 | 16 | 13.11 | 20.21 | 2.91 | 5.20 |
| 100000 | 1 | 51.97 | 71.55 | 0.92 | 1.46 |
| 100000 | 4 | 43.09 | 44.46 | 0.72 | 1.14 |
| 100000 | 16 | 79.21 | 105.06 | 1.41 | 3.36 |

In one paired insert per size, with the trigger off then on, 10,000 rows took 722 and 1,131 ms. For 100,000 rows it was 8,560 and 12,701 ms. Initial totals took 5.75 and 44.14 ms. The larger history occupied 30,430,400 bytes of row values excluding indexes, WAL and page overhead. Write times include other ledger triggers, exclude commit time in the rolled-back control, and overlap other tests on the same host. Repeat in isolation before capacity planning.

A separate four-lane TestMillion import with history enabled verified ownership and amounts on 1,000,000 synthetic transactions across 2,000 connections and no unfinished cursors. Publication took 149.632 s locally. This is an ingestion experiment across tenants, not a single million-change comparison.

## Erasure cost

Deleting the benchmark user exposed repeated foreign-key scans in the existing ledger. The original timeline index began with user_id, but cascading from a transaction looks up transaction_id. Migration 007 indexes that column. The migrator wraps files in a transaction, so schedule a maintenance window for an existing large ledger and test storage and lock impact on a clone first.

On an empty disposable myfinance_test database, run the following after migrating. The exercise resets the fixture between trials inside a rolled-back transaction. One neighboring tenant must survive each deletion.

```sh
psql "$TEST_DATABASE_URL" -X -f verification/decision/purge.sql
```

Local statement milliseconds with 5,000 purchases per user, excluding commit, index build and backup retention. The delete median fell from 583.78 to 70.55 ms. Insert medians were 487.24 and 516.31 ms. Three trials per setting on a shared host are exploratory.

| Trial | Indexed | Insert ms | Delete ms |
|---:|:---|---:|---:|
| 1 | no | 609.69 | 553.12 |
| 2 | yes | 885.48 | 79.27 |
| 3 | yes | 475.82 | 63.20 |
| 4 | no | 479.10 | 647.37 |
| 5 | no | 487.24 | 583.78 |
| 6 | yes | 516.31 | 70.55 |

The earlier ingestion and SQL timings above used migration 006 before adding this index. Use the same schema for exact replication. The comparison script also supports 007.

Timings above predate the transaction-local restore token. Rerun on the target host before setting capacity or latency goals.
