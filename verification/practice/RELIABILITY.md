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

## Checking the deployed surfaces

The [production smoke workflow](../../.github/workflows/myfinance-smoke.yml) checks the portfolio entry and standalone guest host independently. Each must serve its own workspace, report reachable storage and a passing budget retry, and return a timely order heartbeat, valid closed BTC windows, a fresh book and daily history. A failed host gets one retry. These checks create monitor traffic and can wake order processing.

The schedule does not poll the optional Go pilot. For a release check, manually run the workflow with `check_replay` selected. This starts a separate job that can wake the worker. It requires a current receipt within 16 minutes, a revision, a bounded sample count and two transactions and ledger events after two deliveries. A historical result can help a visitor review an earlier run, but fails the freshness check. Practice health and the replay card load independently.

## Recovery and data boundaries

Run `node scripts/test-outlook.mjs` from this directory with Node 24. The test creates a fresh SQLite database from the practice migrations, enables WAL, and backs up two fictional accounts and a worker heartbeat. It changes the source revision after the backup and closes the source. Two new files restored from the same backup must pass integrity checks and match the earlier account revisions, cash, holdings, next-check times and heartbeat. The test removes its own temporary directory. It accepts no database path or provider configuration.

This checks local SQLite recovery. For a hosted recovery rehearsal, use a separate disposable D1 binding with fictional records, recover to a new binding, and verify the same invariants before testing a second order check. Record the backup timestamp, restore duration and any missing revisions. A local pass does not establish a hosted recovery time or data-loss bound.

The offline suite restores snapshots of two fictional owners into a second in-memory database twice and compares revisions, ownership, orders, calendar entries, holdings and balances. It runs overlapping sweeps, checks that only the winning revision persists, and tests a cancellation during a quote fetch. It also exercises a feed outage and recovery. This is an application-level rehearsal. No live account or host backup was accessed.

If the monitor flags a persistent incident, compare the heartbeat, queue age, fresh quote timestamps and chart boundaries. Pause claims of freshness until the affected check recovers. Never infer fills for an unseen price interval. Confirm that pre-incident balances, order IDs and ownership agree in a disposable restored copy before considering any production restore. CSV exports are not whole-account backups.

## Reproduce the UI

The isolated browser tests serve fixtures through Playwright route interception. Run `python scripts/outlook-ui.py` with Python Playwright and Chromium. The release test covers a late paycheque, a surprise cost, a calendar export, an investment reason and a saved reflection across four widths. The public site supplies fonts, its host router and the full classic simulator separately.

## Monitor the sampler

Open [Service health](https://myfinance.aryansaini.dev/#status). Each of the 96 buckets covers 15 minutes, including the current partial window. Three sampled routes count toward coverage even when a route returned an error. The strip highlights observed server errors ahead of partial coverage. Empty buckets have no known outcome. Raw scheduled hits include multiple hosts and retries. They cannot establish the number of unique scheduler invocations.

The scheduled smoke workflow checks both public hosts. A separate read-only job fails when it cannot find a successful browser step in the last 36 hours among the five most recent successful runs on main. Check [the journey](https://github.com/AryanSaini26/MyFinance/actions/workflows/journey.yml) before interpreting an alert. Both rely on GitHub scheduling. A total scheduler outage can delay both checks. An independent monitor can poll the guest root and portfolio entry without waking the Go replay. No third-party account or periodic replay request is required by this release.

A visible status page retries a historical or unavailable receipt once after 16 seconds. Each attempt times out after seven seconds. Navigation and manual refresh cancel the old request and timer. The current revision and time from the public pilot remain separate from the practice deployment. This status check never reads a private ledger.

### Monitoring gaps

The status view reports the longest and trailing runs of empty 15-minute
intervals across the last 95 completed slots. The open slot is shown in
the chart but excluded from these statistics. A gap means no observations
were recorded. It can reflect scheduler delay, delivery or recording failure.
A partial run breaks the empty streak. Server errors are counted separately
and can coincide with a partial run. The latest complete timestamp is the
start of a slot with all three monitored routes, regardless of their outcomes.
These are coverage diagnostics, not an uptime estimate. No extra probes run.
