# Two uploads, one statement

A slow response can lead someone to upload the same file twice, perhaps sorted in a different order. At `0efeae6`, a PostgreSQL test queued two such uploads behind a lock on the same account. One returned 201 and the other returned 500. PostgreSQL reported a deadlock while inserting into `replay_heads`.

Each writer had claimed a different purchase. The first acquired the user's ledger revision, then waited for the second purchase. The second held that purchase while waiting for the first writer's revision. A unique constraint prevented duplicates but could not break the cycle.

## What the importer guarantees

The [private route](../apps/web/src/lib/routes/transactions.ts) parses and classifies the bounded file (1 MB, 1,000 rows) before starting a database transaction. It takes a `FOR NO KEY UPDATE` lock on the active manual account before inserting any rows. Two imports into the same account now wait their turn, even if their files have no rows in common. This costs parallelism within one account. The existing replay head also coordinates ledger revisions for the same user.

One ordered `INSERT … SELECT` sends the batch to PostgreSQL. The input ordinal preserves the order of new rows in the ledger. If any IDs repeat, one additional query compares every input against stored facts, including rows from this upload. PostgreSQL compares amounts as exact decimals. Replaying a row leaves category edits intact.

| Input                                                    | Expected result                                                |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| Two equal purchases with distinct external IDs           | Both stay in the ledger                                        |
| Reversed concurrent retry, including `-5` versus `-5.00` | Both return 201, one publishes the rows, one counts duplicates |
| Same external ID, changed amount, description or date    | 409 `IMPORT_CONFLICT`, entire conflicting upload rolls back    |
| Conflicting duplicates inside a single file              | No rows, changes, replay events or revision committed          |

Separately, the [Go statement query](../services/sync/cmd/sync/reconcile.go) checks account activity in the same snapshot as the postings. If a disconnect commits after the web check but before the worker query, both summary and detailed statements return 404.

## Local measurements

Eight pairs compared `0efeae6` with the route change alone. The median initial import fell from **585.15 to 165.55 ms** (71.7%) and the median retry from **365.55 to 47.05 ms** (87.1%). These are in-process handler times on a shared local machine with Node 24.24.0 and PostgreSQL 16.16 over loopback. They exclude registration, browser and HTTP network time. They do not measure deployed latency or concurrent throughput.

| Pair | First, baseline (ms) | First, batched (ms) | Retry, baseline (ms) | Retry, batched (ms) |
| ---: | -------------------: | ------------------: | -------------------: | ------------------: |
|    1 |                497.6 |               214.3 |                328.3 |                57.5 |
|    2 |                463.2 |               167.4 |                351.3 |                54.3 |
|    3 |                455.4 |               172.1 |                748.1 |                58.5 |
|    4 |                744.6 |               141.2 |                619.4 |                46.2 |
|    5 |                757.4 |               153.5 |                334.4 |                47.9 |
|    6 |                611.7 |               212.0 |                358.9 |                41.5 |
|    7 |                747.2 |               161.5 |                372.2 |                45.3 |
|    8 |                558.6 |               163.7 |                387.9 |                45.2 |

## Reproduce

Use [the development setup](DEVELOPMENT.md#tests-and-ci) with `DATABASE_URL` and `TEST_DATABASE_URL` pointing to a disposable migrated PostgreSQL database ending in `_test`. **The tests truncate users and dependent tables.** Run sequentially.

```sh
npm run test:integration -- --reporter=verbose tests/api.integration.test.ts -t 'CSV'
(cd services/sync && go test -race -count=1 -run '^TestReconcilePostgreSQL$' ./cmd/sync)
```

For the comparison, copy the [same integration test](../tests/api.integration.test.ts) into two checkouts of `0efeae6`. Replace only the route in the second checkout. Run the first command with `-t 'publishes a full 1,000-row'` once per checkout per pair. Alternate which checkout runs first, starting with the baseline. Each invocation uses a fresh Vitest process and fresh users on the same database. The fixture imports 1,000 identical coffee purchases of −1.23 with distinct IDs, then submits them in reverse. It verifies a final total of −1,230.00, 1,000 ledger changes, 1,000 replay events and one revision. CI asserts correctness independent of timing.

To exercise the deadlock, select `-t 'accepts concurrent CSV'` instead. The test waits for both requests to queue in PostgreSQL before releasing the account lock. The database chooses which transaction runs first.
