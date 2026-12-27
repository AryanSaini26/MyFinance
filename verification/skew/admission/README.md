# Does one account fill the statement queue?

**A four-request waiting limit per account helped under overload.** At 960 offers per second with one worker replaced, it raised the share of correct answers within 50 ms from 40.0% to 62.3%. It won all six paired comparisons with replacement and all six without. At 240 offers per second it won none. The public application and sync workers use their existing configuration.

Across 57,600 scheduled requests, the database returned 41,274 correct answers. Of those, 6,991 arrived late. Another 16,326 requests were refused before checkout. Counting only successful query times would miss the biggest cost.

## Selection rule

Decision rule, fixed before measurement. Prefer the capped queue only if, at 960 offers/s with and without worker replacement, it improves the share of timely small-account reads by at least 5 percentage points and total timely share by at least 2 points. No other ordinary account may lose more than 5 points and the noisy account must retain at least half its FIFO timely completions. At 240 offers/s the overall timely share may fall by at most 1 point. This rule limits how much other accounts can lose for an aggregate improvement.

An offer counts as timely if the answer is correct and the elapsed time since scheduled arrival, measured in whole microseconds, is at most 50,000. One answer landed in the 50,000 μs bucket. Counting that answer as late would leave the decision and the rounded percentage-point gains unchanged. Rejections and late answers both count against the offered workload. Accepted work finishes even when late. This keeps the two policies comparable without introducing query cancellation costs.

## What changed

Each row pools six runs. “Small” covers the three 25-entry owners, “Slow” the delayed owner and “Hot” the busiest owner. Percentages use all scheduled requests to the indicated group, including rejected ones.

| Offers/s | Exit | Policy | Timely | Late | Rejected | Small % | Slow % | Hot % |
|---:|---|---|---:|---:|---:|---:|---:|---:|
| 240 | no | fifo | 2879 | 1 | 0 | 100.0 | 100.0 | 100.0 |
| 240 | no | cap | 2865 | 14 | 1 | 100.0 | 100.0 | 99.2 |
| 240 | yes | fifo | 2880 | 0 | 0 | 100.0 | 100.0 | 100.0 |
| 240 | yes | cap | 2878 | 2 | 0 | 100.0 | 100.0 | 99.8 |
| 960 | no | fifo | 3725 | 2985 | 4810 | 48.8 | 13.1 | 18.9 |
| 960 | no | cap | 7274 | 743 | 3503 | 83.0 | 64.7 | 30.6 |
| 960 | yes | fifo | 4610 | 2415 | 4495 | 54.5 | 19.0 | 26.4 |
| 960 | yes | cap | 7172 | 831 | 3517 | 82.0 | 62.8 | 30.5 |

Median of six per-run measurements, in milliseconds. Size columns show p99 latency from scheduled arrival to response for completed reads, including late ones. Offer lag measures how late the generator enqueued or refused work. Pool wait covers connection acquisition. Recovery includes the replacement delay and the reclaimed read.

| Offers/s | Exit | Policy | 25 | 250 | 2,500 | 10,000 | Pool p95 | Offer lag p99 | Recovery |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 240 | no | fifo | 6.577 | 19.087 | 14.873 | 29.064 | 0.004 | 2.035 | — |
| 240 | no | cap | 15.329 | 30.598 | 18.694 | 34.151 | 0.004 | 3.465 | — |
| 240 | yes | fifo | 7.045 | 20.576 | 15.390 | 30.872 | 0.004 | 3.449 | 36.608 |
| 240 | yes | cap | 10.191 | 24.309 | 16.744 | 33.289 | 0.004 | 3.561 | 35.716 |
| 960 | no | fifo | 68.169 | 77.357 | 68.350 | 83.931 | 0.001 | 3.682 | — |
| 960 | no | cap | 57.394 | 58.929 | 64.832 | 71.939 | 0.001 | 3.849 | — |
| 960 | yes | fifo | 63.383 | 65.249 | 66.692 | 73.635 | 0.001 | 4.022 | 28.806 |
| 960 | yes | cap | 55.827 | 61.331 | 62.063 | 69.463 | 0.001 | 4.196 | 30.457 |

The cap passed the selection rule in this workload. With steady workers it gained 30.8 percentage points at 960/s and lost 0.5 points at 240/s. With replacement it gained 22.2 points and lost 0.1 points respectively. Even with the cap, the busiest owner received only about 31% of its offered reads on time under overload. The slow owner improved by over 43 points in both overload cases.

**Next decision.** Keep this as a benchmark candidate. Before using it on a live service, run longer traces with realistic tenant mixes, test cancellation and distinguish a single abusive burst from several legitimate large accounts. The short runs on shared hardware vary enough that an exit trial can outperform a no-exit trial. Compare the paired policies within each exit condition. These numbers cannot establish sustainable capacity or the effect of a worker failure.

## Experiment

The local setup used Go 1.26.12 and PostgreSQL 16.16 on a shared nine-logical-CPU runner. The earlier [burst study](../README.md) used one account per size and an instantaneous queue. Here an open-loop generator schedules requests at fixed intervals for two seconds, without waiting for replies. For each seed (471–476), each block of 16 arrivals shuffles 11 ordinary slots and five slots for one busy account. Every comparison uses the same accounts and scheduled arrivals. The order of the four rate/replacement pairs and the order of policies inside each pair are randomized.

- The harness uses 12 synthetic owners, three each with 25, 250, 2,500 or 10,000 transactions. Every read runs the aggregate Go statement SQL and verifies the count and owner-specific closing balance. Account 11 has 10,000 entries and sends 5/16 of the traffic. Account 4 has 250 entries and adds 12 ms of simulated latency while holding a connection.
- Four worker goroutines share four warmed PostgreSQL connections. Both policies dispatch accepted requests in FIFO order. Both refuse new arrivals when 24 requests are waiting. The candidate also refuses an arrival when four requests from that account are already waiting. Running reads do not consume waiting slots.
- In exit runs, the first worker to check out a connection at least one second after the start releases it before SQL, starts a successor and exits. The successor waits 25 ms and reclaims the request. Recovery measures elapsed time until its response. The exact request can differ between policies. This exercises goroutine replacement before a read. It does not measure recovery from a process crash.

## Reproduction

Use an empty, migrated PostgreSQL database on 127.0.0.1 whose name ends in `_test`. Set `TEST_DATABASE_URL` to this disposable fixture. The test inserts owned rows, analyzes the transactions table, and deletes the fixture owners at the end. Run from the repository root.

```sh
export MF_ADMISSION_DIR="$(mktemp -d)"
(cd services/sync && go test -count=1 -v -run '^TestStatementAdmission(Trace)?$' ./cmd/sync)
python3 verification/skew/admission/summarize.py "$MF_ADMISSION_DIR" > "$MF_ADMISSION_DIR/results.txt"
python3 verification/skew/admission/report.py "$MF_ADMISSION_DIR/results.txt"
```

The [Go study](../../../services/sync/cmd/sync/admission_test.go) writes one CSV per run in arrival order. The summarizer checks the request sequences, pool and elapsed times, replacement counts, and pairing. Only [48 run summaries](pairs.csv) are checked in. Run `python3 verification/skew/admission/report.py` without an argument to verify those summaries and reproduce the tables. Times vary by machine and concurrent load.
