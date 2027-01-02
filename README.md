# MyFinance

**[Choose a bank statement tool](https://aryansaini.dev/myfinance/tools/)** No signup or bank connection. Try the fictional examples first.

| What do you want to check? | What you get |
| --- | --- |
| [Why is my bank balance off?](https://aryansaini.dev/myfinance/balance-check/) | Locate running balance gaps and check whether an extra row or reversed sign could explain the difference |
| [Find recurring charges](https://aryansaini.dev/myfinance/recurring-charges/) | Monthly patterns and changes in price with source line numbers |
| [Compare transaction IDs](https://aryansaini.dev/myfinance/statement-overlap/) | A line-by-line overlap report without identifiers |
| [Reconcile a statement and ledger](https://aryansaini.dev/myfinance/bank-statement-reconciliation/) | A CSV of unmatched postings, even when totals agree |
| [Spot potential duplicate charges](https://aryansaini.dev/myfinance/duplicate-transactions/) | Groups by date and amount, with merchant evidence and source rows |
| [Can I afford this before payday?](https://aryansaini.dev/myfinance/before-payday/) | A purchase limit and a breakdown of your remaining balance |

Files stay in the tab. Reports contain dates and amounts. Keep them private. [Full workspace](https://myfinance.aryansaini.dev/) · [Report a confusing result without sharing data](https://github.com/AryanSaini26/MyFinance/issues/76)

Run locally with `python3 -m http.server 8000 --bind 127.0.0.1 --directory verification/practice/public`, then open `/myfinance/duplicate-transactions/`. Run `node verification/practice/scripts/test-quick.mjs` for regression checks.

## How the ledger handles hard cases

[Check overlapping fees and a missing holding](https://github.com/AryanSaini26/MyFinance/tree/539eac9e13437ce41e849ee6b933a8985638c5f8/verification/examples/replay) · [See the test run for 81 count combinations and their replays](https://github.com/AryanSaini26/MyFinance/actions/runs/53317724221)

**[Could two identical holds explain one posted payment?](verification/examples/holds/)** Try the provisional matching example or [download two fictional CSVs](verification/examples/masked/) to test the account check.


**[When does a wider posting window stop helping?](https://aryansaini.dev/validation/#myfinance)** With 50,000 public Chicago payments and a simulated second ledger, moving from four days to seven added no matches and reduced the number of fixed pairs by 511. [Inspect the pairs](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates) or [repeat all 80 SciPy comparisons](verification/practice/WINDOWS.md).

**[Compare an OFX statement with a CSV](https://myfinance.aryansaini.dev/myfinance/#reconcile/ofx)** · [Repeat the parser comparison](verification/practice/OFX.md)

Two ledgers close at the same amount despite different charges. Check the dates and signed amounts locally. The OFX reader matched ofxparse on eight rows from three upstream fixtures and 4,096 generated rows.

MyFinance helps you reconcile bank records and test trading assumptions before acting. Public examples use practice data.

**[Which payment could this be?](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates)** Choose a statement or ledger line to see every counterpart that can still match the maximum number of rows. The inspector also shows when that line can be left unmatched. It never posts a transaction.

Run `node verification/practice/scripts/test-posting-window.mjs` to compare every answer with brute force on 63,504 small cases and stress-test 5,000 repeated amounts.

**[Can these orders fill together?](https://myfinance.aryansaini.dev/myfinance/committee/pitch/?study=volume)** · [Find competing bank charges](https://myfinance.aryansaini.dev/myfinance/#reconcile/overlap) · [Reproduce the results](docs/VOLUME_AUDIT.md)

Three simulated buys passed separately in 514 minutes of a BTCUSDT replay. In 74 of those minutes they needed more volume than they could share. Resize the orders, audit a local file or check a bank statement for rows competing for the same match.

**[Does the winner repeat?](https://myfinance.aryansaini.dev/myfinance/committee/pitch/?study=forward)** · [Check a posting delay](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates) · [Methods and reproduction](docs/FORWARD_AUDIT.md)

A rule that follows the last seven days picked 56 of 108 clear winners. Always picking A got 63 on those same days. Inspect a miss, change the lookback or try a local minute file. In the statement check, change the posting window to see which same-amount pairs are forced by the dates and which could be swapped.

**[Sell F to buy E?](https://myfinance.aryansaini.dev/myfinance/committee/pitch/)** · [Try the smaller order](https://myfinance.aryansaini.dev/myfinance/committee/pitch/?case=96&size=950)

Lock a group vote for a 30-tick paper switch. The first quotes put switching US$34.11 ahead of keeping F. On tick 12 the final sale fill erases that advantage. At US$9,500 the switch finishes US$37.63 behind. At US$950 it finishes US$1.16 ahead. Trace each difference to a fill, compare unlimited depth, download the vote and pass a new case to the next chair. Links contain only the fictional case and budget.

**[Which child got the deposit?](https://myfinance.aryansaini.dev/myfinance/committee/month/receipts/)**

A six-deposit family example starts with 64 possible assignments. Add the per-child totals and four receipts to narrow those to one. Correct a receipt or change the reporting period to see when the evidence stops supporting a conclusion. This example never takes personal records.

**[Check a brokerage month](https://myfinance.aryansaini.dev/myfinance/committee/month/)** · [Try the corrected statement](https://myfinance.aryansaini.dev/myfinance/committee/month/?example=corrected)

The opening statement lists 20 units. The closing statement lists 18. No trades explain the difference. Inspect the source rows, replace the closing snapshot and see how a late dividend reopens just the USD cash balance. The example is fictional. You can adapt three CSVs for one account and save a private review locally. [Templates, privacy and limits](docs/BROKERAGE_MONTH.md).

**[Was it worth selling?](https://myfinance.aryansaini.dev/myfinance/committee/replay/)** · [Check a transfer gap](https://myfinance.aryansaini.dev/myfinance/committee/history/)

Lock a funding rule before revealing paper returns. Replaying two meetings can leave the same holding C$400 ahead or C$200 behind. Edit the dates, cash and proposals or inspect how a late correction reopens a transfer. [Examples and scope](docs/COMMITTEE.md#replay-a-sale).

**[Run a paper investment meeting](https://myfinance.aryansaini.dev/myfinance/committee/)** · [Check brokerage CSVs locally](https://myfinance.aryansaini.dev/myfinance/committee/imports/)

Two teams ask for C$13,000 from a C$10,000 reserve. Vote solo or invite a group, agree on a funding rule and compare the outcome with keeping the reserve. Reverse the speaking order to see the same votes swing from C$80 ahead to C$40 behind. [Rules, privacy and verification](docs/COMMITTEE.md).

**[Would a Brampton pass save money?](https://myfinance.aryansaini.dev/#decisions)** · [Compare broker fees](https://myfinance.aryansaini.dev/#decisions/investing) · [Match a transfer](https://myfinance.aryansaini.dev/#decisions/transfers) · [Change one paper decision](https://myfinance.aryansaini.dev/#decisions/replay)

The fictional commuter spends C$150.70. A C$148.50 pass would cost C$70.40 more because the trip home starts on the TTC. Try the local 6 / 6 / 5 / 5 schedule, move June 26 to June 20 and see the lowest-cost option change. Keep a plan for a private comparison with posted charges. [Assumptions, sources and verification](docs/DECISION_REPLAY.md).

**[Can the club commit C$1,000?](https://myfinance.aryansaini.dev/#reconcile/club)** · [Check a pending cancellation](https://myfinance.aryansaini.dev/#reconcile/exposure)

Enter fictional claims and posted debits. See which payment reference changes the answer, inspect the assignments at both balances and pass the review to a second officer. [File format, assumptions and verification](docs/CLUB_CLOSE.md).

**[Was the purchase made twice?](https://myfinance.aryansaini.dev/#reconcile/bank)** · [Replay a paper order](https://myfinance.aryansaini.dev/#reconcile/fills) · [Explain the C$523 change](https://myfinance.aryansaini.dev/#reconcile/portfolio)

Try 17 fictional histories, step through each delivery and check the close. [Get the JSON cases and handoff guide](docs/LEDGER_REVIEW.md).

[Review partial payments, refunds and corrections](docs/BILL_REVIEW.md) · [Try two fictional payments](https://myfinance.aryansaini.dev/#activity/bills)

[![Build and tests](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/AryanSaini26/MyFinance/actions/workflows/ci.yml)

Two grocery purchases can add up to the correct balance even when both amounts are wrong. MyFinance compares statements, keeps a history of review decisions and reopens the affected day when the evidence changes. A private Go service imports transactions into PostgreSQL. The public app uses fictional examples and a browser-local CSV comparison.

**[Try the statement check](https://myfinance.aryansaini.dev/#reconcile/split)** · [Open the cash forecast](https://myfinance.aryansaini.dev/) · [Inspect the Go query](services/sync/cmd/sync/reconcile.go)

Choose **Same-day purchases**. Classify the discrepancy, then change the example. The total stays at C$25. The application asks for a new review. No money moves.

**[How late can payday be?](https://myfinance.aryansaini.dev/#overview/compare)** Move payday one day later. Both forecasts close at C$2,935, but the later deposit leaves you C$15 short on May 15. At seven days late, C$1,620 of income also moves outside the 30-day window. Preview the date on the chart, test C$140 per week and undo the change.

[Compare](verification/practice/public/myfinance/paydays.mjs) runs all 15 delays against the same schedule, bills, optional cost and cash minimum. It measures the low before same-day deposits. When a transfer can be skipped, the result can change discontinuously. The summary stops at the first missed minimum, and the comparison leaves out the fixed-schedule spending limit. [Check the arithmetic](verification/practice/scripts/test-paydays.mjs) or [run the browser journey](verification/practice/scripts/paydays-ui.py).

**[C$50 paid against a C$80 bill](https://myfinance.aryansaini.dev/#activity/bills)**. Choose **C$50 charge**, then compare a part payment, a lower final price and a separate purchase. The three 30-day closing balances are C$2,855, C$2,885 and C$2,805. Only the first keeps C$30 due. Undo restores the full bill.

In guest CSV review, **Find a reserved bill** lets a reviewer inspect unpaid bills across the loaded months even if price, category or date disagree. The directory respects the account on imported reservations. Manually created bills belong to the plan. Check the payee against the statement and choose whether the balance is still due. Other suggestions and purchase defaults stay unchanged.

A [part payment](verification/practice/public/myfinance/statement.mjs) posts one expense and reduces the reservation by the same number of cents. The remaining balance keeps the due date and identity. Undo checks both revisions. An edited remainder stops reversal, an edited expense stays in place, and a corrected bank reference for a part payment needs manual review. One row can use a reservation per batch. This is a browser-local exercise with one undo receipt, excluded from private sync. [Test cases](verification/practice/scripts/test-settlement.mjs) cover cross-month totals, duplicate payments, a later settlement, corrections and account boundaries.

[Two CSV imports, one account](docs/CSV_RETRY.md) shows how reversed rows could deadlock, how the fix handles concurrent retries and where it trades parallelism for consistency. [Hosting limits](docs/FREE_HOSTING.md) explains the public, synthetic and private boundaries.

The [recovery exercise](verification/soak) restores two snapshots and redelivers 24 payments across 12 synthetic tenants without adding a ledger event. A separate [57,600-request experiment](verification/skew/admission) tests whether an account can monopolize the statement queue.

## Can the closing balance be right when two transactions are wrong?

Open **Statement check** and choose **Offsetting errors**. The closing difference is C$0.00, but row 3 is C$10 off. Switch to **Complete file** to see how a transfer affects cash without becoming an expense. Try **Same-day purchases** to catch a mismatch that even daily totals miss. All four examples work without signing in or uploading a file.

The [browser and Go/PostgreSQL comparison](docs/STATEMENT_CHECK.md) checks **10,000 synthetic CSV rows across 128 periods**. It compares totals and 5,552 daily balances, including leap day, pending and removed entries, two currencies and one-cent errors. Guests can compare two local CSVs by date, amount and repeat count. The self-hosted dashboard checks daily totals and signed-amount fingerprints from one PostgreSQL snapshot. Statement rows stay in the browser. A separate review request uses a fingerprint of the selected day's evidence. In **Offsetting errors**, mark May 5 as a posting delay and May 7 as a correction, then undo May 5. May 7 stays flagged. No posting changes.

[Run the private mock service](docs/PRIVATE_SANDBOX.md) · [See daily browser checks](https://github.com/AryanSaini26/MyFinance/actions/workflows/journey.yml) · [Review operating limits](docs/RELEASE_BOUNDARY.md)

## What did concurrency cost?

An initial [6,400-request account study](verification/skew) compares 25 to 10,000 entries per tenant at the same four-connection limit. After a worker exit, increasing from four to eight workers lowered throughput from 1,408 to 1,316 checks/s and raised worst-tenant p99 from 283 to 321 ms. Those are local bursts of reads. The import studies below measure a separate workload.

In a follow-up with four workers and one replacement, a four-slot waiting cap per account raised correct replies within 50 ms from **40.0% to 62.3%** at 960 requests/s. It performed slightly worse at 240 requests/s. The [test harness and results](verification/skew/admission) include rejected work in the denominator. The production scheduler is unchanged.

Across [five paired local runs](verification/evidence) of 20 simulated feeds, four Go workers cut median p95 completion from **4.108 s to 1.979 s**. Individual sync p95 rose from **321 ms to 553 ms**. The wait before starting a sync fell enough to offset the extra time inside it. The repository includes all 600 feed timings across load, correction and replay.

The [historical CI load study](verification/production/latency.md) used a different environment. In a [separate scale experiment](https://github.com/AryanSaini26/MyFinance/actions/runs/50891654941/job/157089183135), four workers imported **1 million synthetic transactions in 93.9 s** across 2,000 connections. The test verified ownership and amounts after timing stopped.

## Try the public practice account

[Compare a bank CSV](https://myfinance.aryansaini.dev/#budget) from a guest plan. Try two overlapping Canadian exports, review possible matches and exchange rates, then undo an import without undoing later edits. [Supported columns and limits](verification/practice#compare-a-bank-csv-in-a-guest-budget).

[Delay the first paycheque](https://myfinance.aryansaini.dev/#overview/sample) by seven days. The example changes from a C$130 cushion to a C$15 shortfall. Inspect the date, add a surprise expense and compare the next 30, 60 or 90 days. Monthly plans can save a dated cash calendar.

[Track a paper decision](https://aryansaini.dev/myfinance/#markets) with a one-line reason. [Performance](https://aryansaini.dev/myfinance/#performance) shows cash, realized and unrealized returns, fees and sampled drawdown alongside a buy-and-hold comparison for your first asset.

[Reproduce the order checks](verification/practice/RELIABILITY.md) for 100 synthetic accounts. With the same simulated ten-minute wake-up interval, the 95th percentile for first evaluation fell from 160 to 10 minutes. This measures a test queue, not production response time.

[Set a monthly budget](https://aryansaini.dev/myfinance/#budget) and try the sample month. Reserve a bill, mark it paid and watch the category change without reducing the remaining budget a second time. Export the month as CSV to move a guest plan into an empty signed-in month.

[Review paper fills](https://aryansaini.dev/myfinance/#history) by asset and period. Expand **Why this fill?** to see the recorded quote source, timing, quantity, price, fees and cash impact. New fills also record the reviewed and executed books, spread, any stop trigger and the fee rule. Price checks replay from the stored fill even after order history rolls over. Missing history stays unavailable. The chart follows realized profit after fees. Filtering happens after the full ledger establishes cost basis, so a sale still includes its original purchase cost. These are practice balances. No trades reach a broker.

## Does a faster import make a customer wait longer?

The [bank replay](verification/production/README.md) delivers 50,000 public payments twice. The [concurrency experiment](verification/production/latency.md) uses a separate synthetic workload and reports queue delay, time in sync, end-to-end completion and PostgreSQL activity for one versus four workers. It verifies the ledger after each phase.

[Hosted service checks](https://github.com/AryanSaini26/MyFinance/actions/workflows/myfinance-smoke.yml) · [Recovery history](https://github.com/AryanSaini26/MyFinance/actions/workflows/cold-restore.yml) · [Service targets](verification/soak/README.md)

## Choose a workflow

| Goal | Start here | What runs |
| --- | --- | --- |
| Plan a month or place a paper order | [Practice](https://aryansaini.dev/myfinance/) | Browser plus an optional Google account. No deposits or brokerage access. |
| Trace a duplicate bank delivery | [Bank simulator](https://aryansaini.dev/demo/myfinance/) | Reproducible example with a failed write and a retry. |
| Run the bank sync stack | [Next.js](apps/web) and [Go](services/sync) | Docker Compose with PostgreSQL. Mock or Plaid Sandbox only. |
| Inspect the public release | [Verification package](verification/practice) | Standalone tests for public paper orders, account state and strategy results. |

The hosted build and static preview have distinct test targets. The classic trading simulator uses synthetic books. US share charts may be delayed. A local IEX feed is optional. Paper fills use independently checked reference books and can miss crossings between checks.

## Sync operations

The worker checks database connectivity before starting. Compose runs `/sync healthcheck` against its database-backed readiness route and waits for a healthy worker before starting the web service. The internal `GET /metrics` route requires the same bearer credential as sync stats. It reports foreground sync duration, errors, background recovery and scheduler errors, and pool usage. Counters reset on restart. Logs classify failures without recording payment data, provider response bodies or credentials.

<details><summary>Additional demos and benchmark notes</summary>

**[Compare deposit dates in the live lab](https://aryansaini.dev/lab/?project=myfinance)** · Use the example without an account, share a scenario, or sign in to save the settings. The full cash calendar supports 0, 3, 7 and 14-day delays after business-day adjustments. Transfers keep their own settlement dates. Run `node scripts/test-deposit.mjs` from `hosted/` after installing dependencies.

**[Will rent clear before payday?](https://aryansaini.dev/payday/)** Change rent and take-home pay, then shift the pay schedule by seven days. In the example a $130 cushion turns into a $15 shortfall. No sign-up or bank link. Inputs stay in the tab unless you export a plain-text file. The public site counts aggregate actions without collecting field values.

**[Try the 90-day replay](https://aryansaini.dev/household/)** · [Inspect a redelivery](https://aryansaini.dev/household/?step=5) · [Paper terminal](https://aryansaini.dev/terminal/) · [Release checks](verification/production/WORKSPACE.md)

Start at **March preview**. A pending purchase changes ID and amount when it posts. Advance to the corrected statement, then replay the same delivery. Compare the entry count, net worth and monthly surplus. This runs entirely on fictional data. The separate PostgreSQL tests below exercise worker recovery.

**[Can the ledger survive a second restore?](verification/soak/README.md)** I killed 12 workers mid-import, restored their checkpoints and finished all 12 imports. After another restore I replayed 24 payments. No duplicate transactions or ledger changes appeared. The drill also checks account ownership and stable IDs.

**[Two-hour replay logs](verification/soak/README.md#two-hours-on-postgresql)** · 7,200 steady calls and 57,600 mixed deliveries on synthetic accounts. Mixed p99 was 13.810 ms from scheduled arrival. Recovery took 120.14 s including the lease. Both runs cleared their targets.

**[30-second retry demo](https://aryansaini.dev/demo/myfinance/?scenario=after&step=lost)** · [Two-process benchmark](verification/fair) · `python3 verification/fair/report.py`

A shared queue across two Go processes eliminated busy retries in two studies, from **1,278 and 2,045 to zero**. Latency at 95% skew got worse in one study and better in the repeat. I kept the scheduler experimental.

**[Why did November go over budget?](https://aryansaini.dev/demo/myfinance/#replay)** A saved CAD 960 report becomes CAD 1,044 after three edits. Exclude each change to see which one matters. Decision Replay stores the original limit and reconstructs committed changes in Go and PostgreSQL. An independent Python model checked **10,000 revisions** across 100 synthetic histories. [Design, reproduction steps and measured write costs](verification/decision)

**[Retry a bank import after a lost reply](https://aryansaini.dev/demo/myfinance/?scenario=after&step=lost)** · The fictional ledger already has nine entries. Retry the same two purchases and check that the count stays at nine. [Try paper trading](https://aryansaini.dev/#try-myfinance).


</details>

## Where did the extra $32 go?

In **Spending**, select Dining or Groceries to see the purchases behind the totals. In the fictional December worksheet those categories are $38 over their limits, with $6 left in Subscriptions. The $120 pending debit stays separate. Turn off rollover to see why the gap grows to $124. Try moving $5 from Subscriptions to Dining in the draft and check which category would go over.

[Budget calculations](hosted/lib/statement.ts) · [1,000 randomized carry histories](hosted/scripts/test-review.mjs)

## Paper trading terminal

[Replay a strategy](https://aryansaini.dev/terminal/?view=strategy) · Choose Trend, Momentum or Reversal. Play through the first entry, the largest decline and the recovery. Raise the cost per switch and compare the last 30% with the full period. Export the observations, assumptions and trade log for reproduction.

The opening example uses 360 synthetic closes. For a different history, open Investor view and choose **Compare strategies** on a range with at least 42 closes. Both lines start at 100 after 21 observations. Each signal changes fractional exposure at the following close. The private Strategy lab instead buys whole shares at the following open with configurable fees, slippage and windows. Neither model places real orders. The split periods reuse the same history and cannot demonstrate future performance.

[Practice on live Kraken depth](https://aryansaini.dev/terminal/?lesson=depth#investor) · [Open the synthetic terminal](https://aryansaini.dev/terminal/) · [Read the execution model](hosted/README.md#streaming-terminal) · [Run the checks](hosted/scripts/test-terminal.mjs)

Compare the estimated execution price for a small and large BTC, ETH or SOL order. The simulator checks Kraken’s book checksum, uses up to ten price levels and pauses on stale data. Stock orders reserve buying power, support DAY expiry and allow resting limits to be replaced.

Click a chart price to draft a limit order or set a bid alert. Try a stop-limit order, attach linked exits, model fees and slippage, or rewind a partial fill. Press **/** and type **MSFT TAPE** to inspect top-of-book quotes. The private build can listen directly to IEX quotes through Alpaca. All trades execute in a local simulator. Simulated activity never moves money or touches the bank ledger.

The browser engine processed 100,000 unique synthetic quotes plus 20,000 duplicate deliveries. All 3,000 fills were unique, positions and integer cash matched the independent calculation after each quote, and replay reproduced the ledger. This measures deterministic execution, not exchange performance. Run `cd hosted && npm test && npm run benchmark`.

The hosted app and Next.js both use the same daily execution module. Static terminal assets are mirrored for independent deployment and checked for drift in the root test suite.

## Can imports survive a database restore?

I killed 12 worker processes during the second fetch of a simulated bank import, then restored a PostgreSQL backup into a fresh cluster. No partial rows were visible before recovery. Two workers finished all **12 imports with 12 remaining fetches**, 24 transactions and 24 ledger events. Each tenant published exactly once. The test checks owner, amount, cursor, fence and checkpoint cleanup after an extra poll.

[Step through recovery](https://aryansaini.dev/demo/myfinance/?reading=6#decision) · [Go test](services/sync/internal/syncer/restore_test.go) · [Cross-runner workflow](.github/workflows/cold-restore.yml)

The local run used two successive PostgreSQL 16 clusters on one machine. Recovery took 121.737 seconds from starting the replacement workers, including remaining time on the original two-minute leases. This excludes backup and restore time. The workflow now adds a third runner for post-commit redelivery. It measures cold recovery from a complete snapshot. It does not cover concurrent primary failover or lost writes after a backup.

To reproduce, use the workflow on a disposable runner. It creates a fresh database named `myfinance_restore_test`, applies migrations, stages the interrupted imports, transfers a synthetic dump and restores it to an empty database. Both phases run the Go race detector. No linked accounts or external credentials are needed.

## What if one bank stops responding?

[Compare recovery schedules](https://aryansaini.dev/demo/myfinance/#decision) · [All 15 runs](verification/isolation.csv) · [PostgreSQL integration test](services/sync/internal/syncer/isolation_test.go)

One simulated feed stalled for 1.5 seconds. With a single recovery worker, none of 24 other feeds finished before it. With two, all 24 finished first in every round. Median p95 completion time for those other feeds fell **68% (2,255 to 722 ms)**. Two separate processes with one worker each measured 798 ms. All 375 synthetic imports reconciled across the three configurations.

Set `SYNC_RECOVERY_WORKERS=2` to opt in. The default is one, with a maximum of four per process. Workers share local admission control. Independent processes use the same PostgreSQL claim, lease and fencing checks. More workers can increase provider load. If all slots stall, queued work still waits.

Each round rotated the three configurations on one host with a disposable database. A barrier released the workers after connection setup. The parent sampled visible commits every 5 ms and took the 23rd of 24 completion times per run, then the median across five rounds. It checked owners, identifiers, amounts, cursors, claims and event counts. These timings apply to this controlled fault only.

To reproduce, point `TEST_DATABASE_URL` at a fresh migrated **throwaway** test database. The test truncates its fixtures. From `services/sync` run `MF_ISOLATION=disposable go test -run '^TestRecoveryIsolation$' -count=1 -timeout 150s -v ./internal/syncer`.

## What happens when imports overlap?

| Test | Result | What it checks |
| --- | --- | --- |
| [Replay public payments](verification/production/README.md) | 50,000 records imported twice, 50,000 ledger events | Repeating the import produced no duplicates or mismatched rows. |
| [Schedule by bank connection](verification/RECOVERY.md) | 5,110 contention retries with FIFO, **zero** with keyed dispatch | Across 12 paired single-process tests, 7,680 requests reconciled to 3,840 unique events. PostgreSQL still enforces correctness between processes. |
| [Inspect all 24 runs](verification/arrivals.csv) | Queue delays varied with the share of traffic on the slow connection | Removing retries can still leave requests waiting. |

**4,602 → 7,432 rows/s** · Reusing prepared statements raised median import throughput 61.5% in five paired four-worker trials with 10,000 synthetic rows per load. Per-item p95 fell from 489 to 340 ms. These are database benchmarks with simulated feeds. A separate local comparison measured a 28.1% throughput gain. [Paired study and single-worker tradeoff](docs/paired-sync.md)

**[Explore recovery under load](https://aryansaini.dev/demo/myfinance/#experiment)** · A process exited with an active lease. The [recovery worker](services/sync/internal/syncer/recovery.go) picked it up automatically after 121.2 seconds. An exit after commit required zero additional writes. [Crash tests, 24 arrival trials and replica promotion](verification/RECOVERY.md)

```bash
# PostgreSQL 16 tools on a disposable Linux runner
python3 verification/promotion.py
```

## Run locally with Docker Compose

Install Node.js 24 and Docker Compose v2. The default demo uses simulated bank data and needs no provider credentials.

```bash
git clone https://github.com/AryanSaini26/MyFinance.git
cd MyFinance
npm run env:init
docker compose up --build
```

Open [localhost:3000](http://localhost:3000), create a local account and try these cases.

1. **Replay an import.** In **Profile**, connect a simulated institution and sync twice. Check that **Transactions** still has two imported rows. Change a category and sync again to see whether your edit survives.
2. **Move rent before payday.** In **Goals → Wealth planner**, pin the budget and change a due date in **Cash calendar**. A positive monthly surplus can still leave a shortfall on rent day. Save a version and compare it in **History**.

For a browser-only demo, run `npm ci` and `node scripts/build-offline.cjs`, then open `MyFinance_Workspace.html`. See [development, configuration and troubleshooting](docs/DEVELOPMENT.md).

[All experiments and limits](EXPERIMENTS.md) · [Dashboard](https://aryansaini.dev/work/myfinance/#finance-view) · [Hosted workspace](hosted) · [Replay 50,000 public payments](verification/production/README.md)
