# How long does the last account wait?

Twenty feeds enter a batch together. One or four workers import five pages per account into a four-connection PostgreSQL pool. Each phase checks every row, cursor, lease, amount, canonical ID and owner. The correction changes, removes and repeats existing rows. Redelivery must preserve exactly 11,500 ledger events for 10,000 transaction records.

In the [earlier run](https://github.com/AryanSaini26/MyFinance/actions/runs/51708707638/job/159847366048), worker count and throughput were measured separately from queue delay. The [workload](../../services/sync/internal/syncer/replay_scale_test.go) now records dispatch delay and service duration in the same account order. The [report](../replay_report.py) adds them before taking the nearest-rank p95. Adding two p95s would mix different accounts. With 20 samples the p95 is the 19th completion. Each reported p95 is the median of five paired runs, alternating which configuration starts first.

Four Go workers reduced median end-to-end p95 from **4.49 s to 2.07 s** over [five paired loads of 20 simulated feeds](https://github.com/AryanSaini26/MyFinance/actions/runs/51715857576/job/159870613523). Queue time fell even as the p95 for an individual sync rose from 245 ms to 461 ms.

In a [separate PostgreSQL benchmark](https://github.com/AryanSaini26/MyFinance/actions/runs/50891654941/job/157089183135), four workers imported **1 million synthetic transactions in 93.9 s** across 2,000 connections. The test verified ownership and amounts after timing stopped. Both measurements come from the linked CI revisions.

## Read the evidence

Open [MyFinance checks](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml) and select the summary or the postgres-replay artifact. Compare completion p95 at equal batch size. A longer service time can still produce earlier completion if dispatch delay falls.

The observer polls PostgreSQL every 10 ms on a separate connection during each phase. It counts active client backends by wait type in the disposable database and excludes itself. No wait event can include active computation. Samples count observations, not durations. Brief waits can be missed. A pool wait is recorded independently by Go. A lack of observed lock waits does not establish that throughput is CPU-bound. Sampling itself costs work.

## Failure and recovery

The [cross-runner drill](../../.github/workflows/cold-restore.yml) replays work after process loss, restores a second snapshot and checks duplicate deliveries. [Mixed traffic](../../.github/workflows/mixed.yml) exercises concurrent deliveries during a worker crash. Fast replay runs on pull requests. Select wall mode for the two-hour tests. Keep the [historical soak receipts](../soak/README.md) separate from new fast trials.

The public application uses simulated orders. Its scheduled health check targets a reachable store, an order heartbeat under 30 minutes and a BTC book under 20 seconds old. One retry precedes a failed check. The Actions history shows sampled results and missed schedules cannot count as successes.
