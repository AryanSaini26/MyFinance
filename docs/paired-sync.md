# Fewer round trips for bulk imports

The old sync worker sent an unprepared SQL upsert for each row. The worker now prepares the statement once when a page has at least eight changes and reuses it within the same database transaction. The order, conflict handling, fence checks and rollback boundary stay the same. One-off syncs avoid the preparation cost.

The [paired experiment](https://github.com/AryanSaini26/MyFinance/actions/runs/50736060370) compiled both builds on one runner and alternated execution order over five trials per build. Each used a synthetic provider, PostgreSQL 16 and 20 items per phase. The table shows medians of trial throughput and of each trial's item p95. Every phase reconciled with zero mismatches.

| Phase | Workers | Before, rows/s | Prepared, rows/s | Before p95 | Prepared p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| load | 1 | 2045.1 | 3503.4 | 284.5 ms | 167.3 ms |
| load | 4 | 4602.2 | 7432.3 | 489.0 ms | 339.9 ms |
| correct | 1 | 2154.2 | 2897.5 | 53.1 ms | 39.1 ms |
| correct | 4 | 5240.7 | 7589.2 | 80.5 ms | 58.8 ms |
| replay | 1 | 2313 | 3414.3 | 44.0 ms | 35.0 ms |
| replay | 4 | 5534.9 | 8349.5 | 73.9 ms | 53.3 ms |

At four workers the 10,000-row load gained 61.5% in throughput and item p95 fell 30.5%. One worker still had a lower p95. For a latency-sensitive foreground sync, adding concurrency alone is a poor choice. These timings describe the synthetic database workload. They exclude real bank API latency.

[Machine-readable medians](paired-sync.json) · [Alternating runner](../verification/paired_sync.py) · [Run both builds](../.github/workflows/paired-sync.yml)

## Recovery during mixed traffic

The [150-second drill](https://github.com/AryanSaini26/MyFinance/actions/runs/50734998233/job/156557217112) deliberately killed one process after a lease claim, then scheduled 1,200 deliveries at eight per second across eight other connections. Half of the traffic went to one connection with a simulated provider delay. A retry recovered the ninth connection in 120.14 seconds after the kill. The run reconciled 600 distinct purchases plus the recovered item with 601 ledger changes and no outstanding work. From scheduled arrival through completion, p95 was 11.65 ms and p99 was 12.74 ms. Queue age at p99 was 1.08 ms.

The drill uses a synthetic feed on a disposable database. It explicitly retries the crashed item after its two-minute lease expires. This measures recovery under a known retry schedule. Live discovery time depends on worker polling. The [mixed workflow](../.github/workflows/mixed.yml) supports short and two-hour modes. Its single-record pages exercise the unchanged single-row path independently of the bulk optimization.
