# What changes when the same price arrives twice?

Two orders each ask for one BTC. The best offer shows one BTC. The previous engine filled one order, then filled the other when it saw the very same observation 5.5 seconds later. The new engine subtracts all previous fills for that venue, instrument, side and observation timestamp. Market orders and resting orders spend the same quantity within a portfolio. Another simulated portfolio has its own independent supply. A new observation can supply new size. A timestamped snapshot cannot establish actual traded volume.

Orders are considered in arrival order among those that fit in full. A larger order can wait while a smaller one fills. A triggered stop stays triggered. Positions and pending orders stay on their reference venue until flat and clear. Historical records are preserved. Books and charts have independent cache rules. Completed-bar cache entries and pending requests are scoped to the close. The host retries once across a rollover and leaves gaps when a source is unavailable.

## Reproduce the first evaluation test

From this directory, install the locked dependencies with Node 24 and run `npm test`. The dedicated release suite also runs directly with `node scripts/test-outlook.mjs`. Run `node scripts/first-check.mjs` in this directory to print comparable first-check times. To reproduce the earlier version, pass the path to the verification/practice directory from [8515e9e](https://github.com/AryanSaini26/MyFinance/tree/8515e9ec9edd6518bce9d99bfaf403d6f0dc0489/verification/practice) to the same script.

| Invocation interval | Prior p95 | New p95 | Prior last | New last |
|---|---:|---:|---:|---:|
| 10 minutes | 160 min | 10 min | 170 min | 10 min |
| 5 minutes | 80 min | 5 min | 85 min | 5 min |
| 1 minute | 16 min | 4 min | 17 min | 5 min |

A virtual clock, an empty worker heartbeat and 100 synthetic accounts in local in-memory SQLite. All become due together, immediately after a tick. Each account has a valid BTC limit order below the offer. One market, no missed invocations, no user traffic and no network delay. A first evaluation means the account was checked and rescheduled. No order fills in this workload. The test measures scheduling, not exchange latency, hosting quotas or sustained production load.

The worker pages eight accounts at a time, shares each quote within a sweep and stops starting new pages after 13 seconds. A lease allows at most one start per minute. A regular minute has an allowance of 24 accounts. After gaps, up to 100 accounts can be checked in one sweep. Unchanged accounts only advance their indexed scheduling timestamp. Every write checks the revision and prior deadline, including idle updates. A concurrent cancellation wins. For 100 accounts on the one-minute fixture this takes 120 checks and five quote calls to reach every account. A five-minute fixture takes 100 checks and one shared quote. Production reads and writes depend on data, indexes and feed availability. Measure those before raising the budget.

The [public monitor](https://aryansaini.dev/myfinance/#status) separates scheduled requests from other traffic and reports the outstanding count, oldest wait and worker heartbeat. Monitor classification is informational. No public account IDs or trade details appear there. Traffic can wake the worker. GitHub provides a best-effort five-minute schedule and [can delay scheduled jobs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). See [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [row accounting](https://developers.cloudflare.com/d1/platform/pricing/).

## Recovery and data boundaries

The offline suite restores snapshots of two fictional owners into a second in-memory database twice and compares revisions, ownership, orders, calendar entries, holdings and balances. It runs overlapping sweeps, checks that only the winning revision persists, and tests a cancellation during a quote fetch. It also exercises a feed outage and recovery. This is an application-level rehearsal. No live account or host backup was accessed.

If the monitor flags a persistent incident, compare the heartbeat, queue age, fresh quote timestamps and chart boundaries. Pause claims of freshness until the affected check recovers. Never infer fills for an unseen price interval. Confirm that pre-incident balances, order IDs and ownership agree in a disposable restored copy before considering any production restore. CSV exports are not whole-account backups.

## Reproduce the UI

The isolated browser tests serve fixtures through Playwright route interception. Run `python scripts/outlook-ui.py` with Python Playwright and Chromium. The release test covers a late paycheque, a surprise cost, a calendar export, an investment reason and a saved reflection across four widths. The public site supplies fonts, its host router and the full classic simulator separately.
