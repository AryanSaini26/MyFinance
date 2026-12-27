# Statement comparison under skew

Two randomized rounds. Each cell contains 200 reads per tenant and a fixed pool of four connections. Times are nearest-rank milliseconds. End-to-end includes the wait behind earlier requests in a 400-request burst. Service covers query and decoding. Throughput is the mean of the two burst rates.

| Exit | Workers | Checks/s | Worst tenant total p99 | Queue p95 | Pool p95 | Longest lock observed |
|---|---:|---:|---:|---:|---:|---:|
| false | 1 | 366.6 | 1085.493 | 1024.897 | 0.001 | 0.000 |
| false | 2 | 724.9 | 548.983 | 519.529 | 0.001 | 0.000 |
| false | 4 | 1403.3 | 290.932 | 264.918 | 0.001 | 0.000 |
| false | 8 | 1435.7 | 278.681 | 258.199 | 8.123 | 0.000 |
| true | 1 | 358.3 | 1194.541 | 1051.223 | 0.001 | 0.000 |
| true | 2 | 661.8 | 601.087 | 570.459 | 0.001 | 0.000 |
| true | 4 | 1407.9 | 283.138 | 264.868 | 0.001 | 0.000 |
| true | 8 | 1315.7 | 321.052 | 284.458 | 9.343 | 0.000 |

Uninterrupted runs gained throughput and reduced worst-tenant p99 at every tested step.

With replacement runs first lost throughput at 8 workers. Worst-tenant p99 first rose at 8 workers.

## Per-tenant observations

| Exit | Workers | Entries | Total p95 | Total p99 | Service p95 | Service p99 | Queue p95 | Queue p99 | Pool p95 | Pool p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| false | 1 | 25 | 1023.989 | 1060.338 | 0.320 | 0.425 | 1023.759 | 1059.958 | 0.001 | 0.001 |
| false | 1 | 250 | 1017.978 | 1075.887 | 0.921 | 1.044 | 1017.284 | 1075.250 | 0.001 | 0.001 |
| false | 1 | 2500 | 1030.334 | 1077.741 | 2.557 | 2.791 | 1028.088 | 1075.561 | 0.001 | 0.001 |
| false | 1 | 10000 | 1043.034 | 1085.493 | 8.542 | 10.167 | 1035.770 | 1078.066 | 0.000 | 0.001 |
| false | 2 | 25 | 517.861 | 533.602 | 0.622 | 1.358 | 517.670 | 533.421 | 0.001 | 0.002 |
| false | 2 | 250 | 514.717 | 538.736 | 1.074 | 1.895 | 514.026 | 538.117 | 0.001 | 0.003 |
| false | 2 | 2500 | 522.457 | 543.952 | 2.834 | 3.744 | 520.335 | 541.750 | 0.001 | 0.002 |
| false | 2 | 10000 | 529.833 | 548.983 | 9.730 | 12.331 | 522.457 | 541.478 | 0.001 | 0.001 |
| false | 4 | 25 | 265.534 | 281.998 | 0.455 | 0.768 | 265.009 | 281.735 | 0.001 | 0.001 |
| false | 4 | 250 | 253.336 | 288.697 | 1.157 | 1.513 | 252.593 | 288.082 | 0.001 | 0.001 |
| false | 4 | 2500 | 275.860 | 290.932 | 2.927 | 4.390 | 273.732 | 288.697 | 0.001 | 0.004 |
| false | 4 | 10000 | 273.060 | 289.675 | 9.422 | 10.902 | 264.918 | 281.998 | 0.001 | 0.002 |
| false | 8 | 25 | 261.165 | 267.337 | 0.448 | 0.733 | 258.199 | 264.194 | 7.539 | 10.747 |
| false | 8 | 250 | 259.596 | 267.127 | 1.223 | 1.848 | 254.091 | 265.568 | 8.205 | 11.295 |
| false | 8 | 2500 | 264.927 | 274.727 | 2.809 | 3.601 | 261.273 | 267.173 | 7.892 | 13.314 |
| false | 8 | 10000 | 265.568 | 278.681 | 8.657 | 9.356 | 257.453 | 267.327 | 8.365 | 11.621 |
| true | 1 | 25 | 992.317 | 1162.863 | 0.293 | 0.358 | 992.088 | 1162.619 | 0.001 | 0.001 |
| true | 1 | 250 | 1038.112 | 1132.719 | 0.906 | 3.740 | 1037.406 | 1132.116 | 0.001 | 0.001 |
| true | 1 | 2500 | 1117.953 | 1178.351 | 3.096 | 8.063 | 1115.873 | 1175.889 | 0.001 | 0.001 |
| true | 1 | 10000 | 1062.682 | 1194.541 | 10.078 | 26.528 | 1052.006 | 1186.909 | 0.001 | 0.001 |
| true | 2 | 25 | 561.940 | 589.159 | 0.385 | 1.276 | 561.659 | 588.971 | 0.000 | 0.001 |
| true | 2 | 250 | 560.872 | 596.420 | 1.000 | 2.170 | 560.319 | 595.781 | 0.001 | 0.002 |
| true | 2 | 2500 | 577.741 | 601.087 | 4.720 | 7.457 | 575.630 | 598.821 | 0.001 | 0.001 |
| true | 2 | 10000 | 579.928 | 596.715 | 14.578 | 26.042 | 572.541 | 589.159 | 0.000 | 0.001 |
| true | 4 | 25 | 259.652 | 271.380 | 0.394 | 0.592 | 259.404 | 271.159 | 0.001 | 0.013 |
| true | 4 | 250 | 264.995 | 271.159 | 1.048 | 1.296 | 264.204 | 270.477 | 0.001 | 0.005 |
| true | 4 | 2500 | 269.913 | 274.727 | 3.064 | 3.268 | 266.642 | 272.427 | 0.001 | 0.011 |
| true | 4 | 10000 | 267.431 | 283.138 | 9.140 | 10.230 | 258.428 | 275.768 | 0.001 | 0.001 |
| true | 8 | 25 | 273.252 | 317.365 | 0.358 | 0.544 | 272.820 | 305.768 | 8.719 | 14.860 |
| true | 8 | 250 | 285.368 | 305.768 | 1.072 | 1.301 | 282.210 | 304.222 | 10.801 | 13.650 |
| true | 8 | 2500 | 295.687 | 311.784 | 3.416 | 3.973 | 290.983 | 307.514 | 9.343 | 14.495 |
| true | 8 | 10000 | 297.261 | 321.052 | 11.743 | 12.035 | 285.588 | 309.056 | 8.671 | 11.842 |

## Scope and reproduction

The fixture used PostgreSQL 16.16 and Go 1.26.12 on a shared nine-logical-CPU runner. One synthetic tenant per size. Each tenant has a dedicated account with posted CAD debits. Every response must match the expected count and closing balance. Each round shuffles configuration order and reuses one shuffled queue across configurations. The exit variant ends one worker goroutine after connection checkout at request 134. Its replacement reclaims that request. This measures a controlled worker exit before a read, not a process crash during a commit.

A separate read-only connection samples waiting PostgreSQL heavyweight locks every 2 ms. The recorded value is the longest observed wait per request. Zero means no wait was sampled. Brief waits may be missed. Connection acquisition includes opening new connections. Queue and service samples are separate. The slowest tenant can vary across configurations. Two rounds are descriptive and do not establish a capacity limit.

To repeat in a fresh checkout with a disposable migrated loopback database ending in `_test`, set `TEST_DATABASE_URL` and an empty `MF_SKEW_DIR`. Run `go test -count=1 -v -run '^TestStatementSkew$' ./cmd/sync` from `services/sync`. Use the new directory as `observations` beside this script. From the repository root run `python3 verification/skew/report.py` to reproduce this report from all 16 CSVs.
