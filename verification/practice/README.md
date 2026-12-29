# Verify MyFinance Practice

**[Explain a fill](https://aryansaini.dev/myfinance/committee/pitch/?case=96&size=9500&explain=1)** · [Fresh ballot](https://aryansaini.dev/myfinance/committee/pitch/?blind=1) · [Compare exit rules](https://aryansaini.dev/myfinance/committee/pitch/?study=path)

The ballot excludes the two worked cases, 96 and 236. Try 236 at all three budgets. A switch can lose at the middle size despite winning at both ends. Simulations do not submit orders.

The exit comparison reads one to 31 complete UTC days of one-minute OHLC prices, one instrument, up to 6 MiB. Use the sample CSV header and ISO timestamps such as `2025-01-02T00:00:00Z`. Both rules follow the same path. The model resets every hour, fills at thresholds, ignores fees and slippage and sums 24 equal-size differences without compounding. Bounds that allow either winner remain unresolved. Selective row counts assume an existing index and exclude its construction. They are not latency measurements.

**[Review a split contribution](https://aryansaini.dev/myfinance/committee/month/receipts/)**

Try the half-split rule and confirm January. The six synthetic contributions admit 141 assignments before that receipt and 51 afterward. Use short aliases only in local CSV files. A corrected statement replaces the previous one in the tab. Pending and unsupported entries require review. This is an educational reconciliation tool.

Run `npm test` for the deterministic model checks. With Playwright and Chromium available, run `python scripts/paths-ui.py` for file handling, keyboard focus, export and paper confirmation. No live account is required.

**[Check a brokerage month](https://myfinance.aryansaini.dev/myfinance/committee/month/)** · [Try the corrected statement](https://myfinance.aryansaini.dev/myfinance/committee/month/?example=corrected)

The opening statement lists 20 units. The closing statement lists 18. No trades explain the difference. Inspect the source rows, replace the closing snapshot and see how a late dividend reopens just the USD cash balance. The example is fictional. You can adapt three CSVs for one account and save a private review locally. [Templates, privacy and limits](../../docs/BROKERAGE_MONTH.md).

**[Would a Brampton pass save money?](https://myfinance.aryansaini.dev/#decisions)** · [Compare broker fees](https://myfinance.aryansaini.dev/#decisions/investing) · [Match a transfer](https://myfinance.aryansaini.dev/#decisions/transfers) · [Change one paper decision](https://myfinance.aryansaini.dev/#decisions/replay)

The fictional commuter spends C$150.70. A C$148.50 pass would cost C$70.40 more because the trip home starts on the TTC. Try the local 6 / 6 / 5 / 5 schedule, move June 26 to June 20 and see the lowest-cost option change. Keep a plan for a private comparison with posted charges. [Assumptions, sources and verification](../../docs/DECISION_REPLAY.md).

**[Can the club commit C$1,000?](https://myfinance.aryansaini.dev/#reconcile/club)** · [Check a pending cancellation](https://myfinance.aryansaini.dev/#reconcile/exposure)

Enter fictional claims and posted debits. See which payment reference changes the answer, inspect the assignments at both balances and pass the review to a second officer. [File format, assumptions and verification](../../docs/CLUB_CLOSE.md).

**[Was the purchase made twice?](https://myfinance.aryansaini.dev/#reconcile/bank)** · [Replay a paper order](https://myfinance.aryansaini.dev/#reconcile/fills) · [Explain the C$523 change](https://myfinance.aryansaini.dev/#reconcile/portfolio)

Try 17 fictional histories, step through each delivery and check the close. [Get the JSON cases and handoff guide](../../docs/LEDGER_REVIEW.md).

[Run the simulation](https://myfinance.aryansaini.dev/) · [Read the privacy policy](https://myfinance.aryansaini.dev/myfinance/privacy/)

This is a reproducible snapshot of the public UI, ledger, quote adapter, Google identity handler and SQLite schema. The client ID is a fixture. The production deployment lives separately from this snapshot and from the private budgeting workspace. This package has no Google account requirement, deployment credentials, real financial data or broker connection.

Use Node 24 or newer. From this directory run:

```sh
npm ci --ignore-scripts
npm test
```

## Try a purchase date

Open the [purchase calendar](https://myfinance.aryansaini.dev/#overview/calendar) with the fictional May plan. A C$250 purchase on payday, May 14, exceeds the available C$130 by C$120. Select May 15 to see how a one-day wait changes the outcome. Apply the cost to the chart, try a delay, then clear it. No purchase is made.

Each day uses the lowest balance before any same-day deposit. One backward pass over the daily lows gives the lowest remaining balance for every possible start date. Subtracting the buffer gives the additional expense that fits through the end of the forecast. A separate forward pass flags earlier breaches. This comparison reserves all scheduled transfers. It replaces a previous trial cost and makes no assumptions about expenses outside the selected window.

In Activity, select a weekly column to filter the ledger. Each window starts seven days after the previous one, with a shorter final week when needed. The chart shows all movements while the list also respects the direction or category filter. In Monthly plan, edit a sample amount to preview the effect before applying.

Run `python scripts/dashboard-ui.py` for the browser journeys, including the keyboard calendar and date replacement. `npm test` checks calendar capacity against a separate replay of the full ledger and checks weekly totals over short, leap and multi-month windows.

## Calendar, portfolio and reliability

[Overview](https://myfinance.aryansaini.dev/) runs a reversible late-pay example. A saved budget can include opening cash, income dates, rent, weekly costs and savings transfers. The end-of-month allocation and minimum dated cash balance are distinct. Scheduled savings fund the monthly target. The forecast uses the anchor month’s schedule and posted entries and bills in the covered months. Other schedules are independent scenarios. Monthly exports include the schedule. Import only into an empty month. The combined entry limit is 360, including no more than 60 unpaid bills.

[Performance](https://myfinance.aryansaini.dev/#performance) marks the account at closed candles and current bids from the actual reference instruments. It compares the selected period against investing the initial value in the first asset. A missing price leaves a gap. The simulator does not silently replace a perpetual with spot. Order size must fit the remaining best level. A new observation can replenish size. Local reasons and reflections are saved as plain text with the simulated fills. Do not enter real account information.

Run `npm test` for the release contracts and `python scripts/outlook-ui.py` for the offline browser flows. [Measurement details, operations and recovery](RELIABILITY.md).

## Compare a bank CSV in a guest budget

In [Budget](https://myfinance.aryansaini.dev/#budget), choose **Try a sample month**, save the plan and open **Compare a bank CSV**. Try the sample, add both expenses and repeat. The second pass should preselect zero rows. A possible match reserves one existing expense with the same day and amount. Check each selection because two real purchases can have identical values. You can edit the category after adding a row.

Try the fictional **RBC example** and then **Cash example**. Two equal purchases on one day appear twice in each export. The second file should preselect only the C$5 debit. Save a receipt or undo the latest import. Undo targets the original IDs and leaves later edits and unrelated purchases in place.

The parser recognizes two specific English layouts from public examples, tested with fictional rows. Check your headers, date order and debit signs before confirming.

* [RBC](https://fininja.ca/banks/rbc/) uses `Account Type,Account Number,Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$` with M/D/YYYY dates. Use exactly one amount per row.
* [Wealthsimple Cash](https://github.com/moonisahmed/wealthsimple-csv-converter) uses `date,transaction,description,amount,balance,currency` and ISO dates. Other custom exports can have different columns. Where ordered running balances exist, preview sums absolute differences between adjacent balances and postings by currency. Expand **Check opening and closing balances** for a separate full-file comparison, or [try the fictional examples](https://myfinance.aryansaini.dev/#reconcile). See [account scope and limitations](../../docs/STATEMENT_CHECK.md).

Enter one dated CAD per USD rate before loading USD expenses. Conversion rounds at the individual cent. Use separate files for different rates. A recognized transfer or card payment is excluded from spending, so inspect the excluded count before confirming. The receipt is local and omits account numbers and descriptions.

For generic files, use a header, ISO dates and one record per line. Use `Date,Amount` (negative for spending) or `Date,Debit,Credit` (positive in one column). Optional `Category` values outside the six budget categories go to Other. The comparison skips credits, other months and rows marked pending in `Status`. It accepts up to 5,000 rows, 512,000 bytes and 300 expenses in the selected month. Only confirmed dates, categories and amounts enter the in-memory guest plan. Reloading or signing in clears it. The file stays in the browser.

## Compare cash timing and measure returns

In a monthly plan, expand **Compare 90 days of cash flow**. Delay the fictional May transfer by two business days. Cash reaches −C$250 on May 5 even though both timelines end at C$890. The example converts US$1,000 at C$1.35 and subtracts a C$10 fee. Use a saved calendar to change scheduled income or rent. Intraday debits come first. A guest can save a baseline for this tab and clear it. Signed-in scenarios stay in the mounted view. The Go parity test independently checks the daily low and closing balance across six schedules.

Drag horizontally on the market, strategy or classic charts. Alternatively use **Measure** and tap two endpoints, or hold Shift while pressing an arrow key. Escape or Clear removes the selection. Returns and drawdown use the selected closes, even on the drawdown chart. The benchmark gap is in percentage points. Annualized returns require at least 365 days. Daily ranges use available sessions. See `scripts/range-ui.py` for mobile and desktop interaction tests.

## Reproduce the public budget and trade review

Run `npm test` to check 1,000 generated monthly CSV round trips, paid bill transitions, a maximum-size import into disposable SQLite, corrections and stale revisions. The worker validates each item and persists the entire plan in one conditional write. An invalid final item rejects the month. Restore accepts only a MyFinance monthly export and never replaces a saved month.

With Python Playwright and Chromium installed, run `python scripts/review-ui.py`. Set `CHROMIUM_PATH` if using a local browser executable. The test exercises guest import, two simulated devices, a dropped response after a committed write, and filtered trade history at five viewport widths. It supplies fixtures for all requests. No sign-in or financial information is needed.

A dropped response triggers a read before any retry. A conflicting budget draft requires review. The app never automatically repeats an order. A failed reconciliation may require refreshing manually. Guest data remains in memory until reload. Export a guest month before signing in.

The History chart accumulates realized USD outcomes per sale, including partial sales. It is not a mark-to-market return. The order CSV covers retained limit and stop orders by placement date. The fill CSV includes market trades and uses execution dates. Filters cover rolling 24-hour periods.

## Compare a trading rule with holding

[Open the strategy lab](https://myfinance.aryansaini.dev/#strategies/BTC/trend/120/5) to inspect the rule and benchmark at each close. Switch to drawdown to compare both with their own high-water marks, including the initial cash before fees. Dates shifts the full period by 0, 7, 14 and 21 days. These windows overlap. Fees varies the cost on each side using the same dates. Download the daily CSV to check the calculations. This is a historical simulation with no automatic orders.

Run `node scripts/test-strategies.mjs` for 576 date and fee comparisons. The guest budget page also has a reversible sample. It fills an empty form and only saves when requested.

## What to check

* Six 20-day decisions start at $10,000. The old position earns the price change into the next close. A changed position then incurs a fee. The buy-and-hold comparator takes exactly one entry. Every amount is rounded to cents.
* The test enumerates all 127 decision prefixes across 21 cost settings. For each of the 2,667 states, a run with the future tape removed must match a full-tape run. Always investing must equal the benchmark, staying in cash must preserve principal, and journal changes must reconcile.
* The identity tests use an ephemeral signing key and in-memory SQLite. They check audience, issuer, nonce, expiry, account boundaries, two independent sessions, optimistic updates, stale deletes and logout. They do not contact Google. The published handler loads Google's own signing keys.
* A missing RETURNING clause once made a successful update appear to fail. Another early implementation skipped the one-day price move between adjacent periods for the benchmark. The repeat-save and always-invest tests cover those cases.

## Live paper account

[Markets](https://myfinance.aryansaini.dev/#markets) · [Budget](https://myfinance.aryansaini.dev/#budget) · [History](https://myfinance.aryansaini.dev/#history) · [Replay](https://myfinance.aryansaini.dev/#replay)

The worker passes authenticated requests under `/api/practice/` to `practice`, market snapshots under `/api/markets/` to `marketData` and daily replay prices under `/api/closes/` to `dailyCloses`. This directory is a verification package. The site router, fonts, hosting and production credentials live separately.

* The CAD plan includes income, a target, six category limits and dated spending. The USD paper ledger starts with $10,000. Neither balance can fund the other.
* BTC, ETH, SOL, LINK and AVAX stream from Hyperliquid. A separate HTTP request verifies signed-in fills. Kraken spot is a labelled fallback. Never mix a preview from one venue with a fill from another. Quotes expire in 12 seconds. A change over 0.5% or insufficient size rejects the order.
* Long-only fills use integer micro-units, cent rounding, 5 basis points and average cost. This is a teaching model. It omits leverage, funding, latency and queue position. No broker orders or wallet permissions.
* Each owner has a versioned document. A compare-and-swap write avoids lost updates across devices. A retry with the same order ID returns the stored ledger. The small-account design caps history at 1,000 fills, 36 plans and 300 manually added expenses per month, with 60 additional slots for settling reserved bills. Full-document reads and ledger reconstruction are linear. At higher volume, move fills into an indexed append-only table and checkpoint balances.
* The suite injects market responses and checks duplicate submissions, concurrent writes, stale prices, venue fallback, overspending, attempted short sales, partial exits, 1,000 fills and separate reset scopes. It requires no network after dependency installation.

For the responsive browser suite install Python Playwright with Chromium and run `python scripts/account-ui.py`. Set `CHROMIUM_PATH` for a custom executable. It uses a local request handler and simulated prices. The hosted app separately supports real Google sign-in. Historical market replays stay in the tab. The six-step sample replay has its own save slot.

## Advanced orders, classic books and market research

[US shares](https://myfinance.aryansaini.dev/#stocks/AAPL) · [Equity perpetuals](https://myfinance.aryansaini.dev/#markets/AAPL/1D) · [Classic](https://myfinance.aryansaini.dev/#classic) · [Service health](https://myfinance.aryansaini.dev/#status)

- TradingView displays the stock and exchange delay. During release testing the public share chart reported a 15-minute delay. The optional read-only IEX helper uses your own Alpaca access locally. Download the source from the Stocks view and follow the instructions there. MyFinance never receives an API key. Run `python scripts/test-iex.py` for the offline file adapter tests.
- For AAPL, NVDA, TSLA, MSFT and AMZN, simulated orders use the separate trade[XYZ] perpetual book. Prices can differ from share prices. This model omits leverage, funding, dividends and corporate actions.
- Market, limit, stop market and stop limit orders share the paper ledger. Conditional orders reserve cash or units, expire after 24 hours and are checked in sequence while Markets or History is open and periodically on the server for new signed-in orders. Crossing between samples can be missed. State changes use the account revision. A gap beyond a buy stop can cause rejection for insufficient funds.
- Classic saves two independent synthetic replay tapes on demand through the same session. The server replays up to 1,800 ticks and 300 actions before accepting a checkpoint. Restoring replaces a local book only after confirmation.
- The monthly plan supports up to 60 outstanding bills. Recording a payment moves its amount from reserved to spent without reducing the available amount twice.
- The hosted router measures account, market, daily and book requests through the aggregate monitor. Its public health endpoint summarizes traffic, HTTP 5xx responses and latency over 96 quarter-hour buckets. Latency uses a fixed histogram with one extra aggregate per request. The sampled percentage counts monitor requests without an HTTP 5xx response. The page flags any route missing from both the current and previous 15-minute buckets. It cannot infer uptime during gaps. The status view reports the upper edge of the p95 bucket and the number of timed samples, which can be smaller than the request count during rollout. The replay check applies the same example expense twice to a new in-memory budget and verifies that one row remains. It cannot certify customer data or bank sync. Third-party embeds are outside these checks.
- Run `python scripts/advanced-ui.py` for mobile and desktop order tickets, planned bills, classic account controls and quote outages. The browser fixtures test the stock frame container without requesting provider data.

## Strategy comparison and background orders

- Run `python scripts/studio-ui.py` with Python Playwright and CHROMIUM_PATH for candle/line switching, trade costs, asset and period deep links, timeline controls, and exchange lookup. Tests use synthetic prices. The live strategy lab requires 204 consecutive completed Kraken daily closes. Signals observe the previous close and execute on the next one. Each switch pays the chosen cost. No strategy trades automatically.
- 60 US symbols are available to the local IEX adapter. It samples every five seconds using personal Alpaca access. Availability varies by exchange activity and permissions. Public widgets can be delayed. Never submit Alpaca keys to the site.
- The deployed router calls `onTraffic(env,ctx)` on market, account and health requests. This schedules a bounded D1 scan after the response. A database lease limits starts to one per minute. Each scan examines up to 24 due accounts in a minute, with bounded catch-up up to 100 after a gap, reuses book observations per venue and symbol, and commits with an account revision check. A concurrent edit wins. Guests stay in memory. Pre-migration accounts enter the queue on their next account write. No historical or inferred fills. Expiry is evaluated even when a quote fails.
- [Production smoke checks](../../.github/workflows/myfinance-smoke.yml) validate the deployed application, database heartbeat, BTC book and completed candle series on relevant main pushes, manual dispatch and a five-minute schedule. Only public read endpoints are used. No access to identities, portfolio values, or order IDs. This is opportunistic processing. Traffic lulls, job delays, disabled schedules and queue pressure can extend intervals. There is no always-running exchange engine or uptime guarantee.
- Two consecutive failed scans or sustained backlog mark the service degraded. A successful scan records recovery. A heartbeat older than 30 minutes is delayed. Check [status](https://myfinance.aryansaini.dev/#status) and Actions logs on an alert. Verify market data availability and database access before re-running. Do not replay user actions. Workflow failures use GitHub Actions notification preferences. There is no separate pager.

## Workspace regression checks

From the repository root, install the root and hosted lockfiles with npm ci and npm ci --prefix hosted. Then, in verification/practice, run npm ci --ignore-scripts and npm run examples to materialize the example frames from the same source. The generated browser assets stay outside version control. Run npm test and see the practice job in the main workflow for the isolated Chromium fixtures.

Overview, Activity, Plan and Markets use the same in-memory workspace. Try a fictional rent charge in Activity after reserving a bill in Plan. Confirm the bill explicitly, inspect the receipt on Overview, then undo the batch. Available cash is the plan income less savings, posted expenses and unpaid bills. The lowest balance is the smallest running balance across ordered cash events, including the starting balance. Simulated US-dollar order reservations are separate from the Canadian-dollar plan. Practice does not connect a bank or broker.

## Repeatable paper exercises

Run `npm test` from this directory. The pitch checks replay 56 ordered pairs over 60 adjacent 30-tick windows from the terminal’s synthetic feed. At each of three budgets they independently reconstruct cash and inventory at normal and high depth. Strict winner changes between instant quotes and normal execution total 410, 257 and 104 in descending budget order. Holding order timing fixed and changing only depth yields 314, 154 and 9. The cases share price paths and are neither independent samples nor market observations.

The receipt checks enumerate all 729 partial assignments with and without confirmed child totals. This is a bounded example of evidence reconciliation. One standing instruction and one single-deposit instruction are available. Neither constrains which histories are possible without supporting receipts.

Run `python scripts/pitch-ui.py`, `python scripts/committee-layout-ui.py` and `python scripts/month-ui.py` with Playwright Chromium. The scripts serve fixtures locally, check phone and desktop layouts, and exercise private downloads. Set `REVIEW_SHOTS` to a scratch directory for screenshots.
