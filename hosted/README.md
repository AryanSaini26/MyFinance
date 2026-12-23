# MyFinance · Hosted workspace

This directory contains the application deployed as a private Site. It has its own lockfile, Worker entrypoint and D1 schema. The source includes the interactive forecast, CAD statement reconciliation, Alpaca paper market data and browser-only practice ledger. It never places broker orders.

## Streaming terminal

Open Paper desk → Open trading terminal. Practice on synthetic ticks or use Connect IEX with an Alpaca paper key. The browser subscribes to quotes and trades directly. Keys stay in tab memory. No order endpoints are used. The two browser-local books per mode do not affect your bank ledger. Use a private device and reset local books before sharing it.

Press / and enter MSFT GP for the chart, NVDA DES for research, ORD for orders, POS for positions, PL for performance, AL for alerts or TAPE for quotes. Switch between tick and clock bars, toggle SMA 20, and click the midpoint chart to draft a limit order or watch the bid. Alerts are one-shot, local to the active book and evaluated only while connected or playing. The quote tape shows top-of-book quotes, not a depth ladder. Clock bars omit gaps.

Market, limit, stop and stop-limit orders consume fresh quotes in FIFO order. Immediate-or-cancel orders get one quote. Good-until-cancelled orders carry unfilled shares forward. Each partial buy with attached exits creates its own linked stop and target. These become eligible on the following quote. Each exit reduces its peer by the filled quantity. Cancelling either cancels both. Cancelling a partly filled parent leaves existing protective exits intact. Sell tickets cannot reuse reserved shares.

Set whole cents per share for optional fees and adverse slippage. The limit caps slippage. The simulator caps fees at the fill price and includes buy fees in cost basis. Estimates use the current quote or order bound and do not account for gaps. These are local modeling choices. Orders never go to Alpaca. The simulator counts one simulated share per reported IEX size unit and each new timestamp as fresh liquidity. This ignores queue priority, market impact and other exchanges. It never infers fills during a disconnection. The daily desk below instead expires unfilled entry quantities at the close.

Run `node scripts/test-terminal.mjs --bench` to compare 100,000 synthetic quotes and 20,000 duplicate deliveries against independent cash and position checks and replay the event log.

## Replay an opening gap without an account

In **Paper desk**, select **Try gap drill**, then **Buy next open**. Expand **Protect position**, keep the $98 stop and $104 target, and choose **Arm exits & advance**. Choose **Next bar**. Ten shares bought at $100 sell at the $90 opening gap before the session rallies to $108. After two $1 fees, the $10,000 practice account holds $9,898. Expand **Performance vs. buy and hold** to compare equity and peak drawdown. This five-day example uses invented prices and requires no API key. Restart clears the session.

### Order and data rules

- Market, limit and stop orders are valid for one subsequent bar. A market order fills at the open. A limit can improve at the open and cannot fill beyond its limit. A touched stop uses the trigger or the opening gap price plus adverse slippage. Rejections and expirations consume a bar.
- A bracket protects an existing long position. Either fill cancels the other leg. Opening gaps take precedence. When both levels are reached after an inside open, daily bars cannot establish which came first. The replay takes the stop first and labels the ambiguity.
- **Markets** carries through actual daily ranges when available. Inspect candles and the 10-session moving average with a pointer or the arrow keys. Select **Practice replay** for a local replay. CSV accepts ascending date,open,high,low,close or date,open,close. Without ranges, only market orders are enabled. A single option series can use the ×100 premium multiplier. The separate indicative options journal cannot supply historical contract ranges.
- Each fill costs one fixed fee. Cash and average-cost allocations use integer cents. The comparison starts with the first tradable open and uses the same costs, whole units and closing marks. Positions are limited to four million share equivalents. The model excludes intraday sequence, depth, intraday queue dynamics, dividends, short sales, assignment and exercise. It sends no broker orders. Export your journal before closing the session.

Run `node scripts/test-market.mjs` after installing dependencies. The [order engine](lib/execution.ts) replays the same synthetic 5,000-bar path twice. An independent sum of cash flows and quantities checks all 4,970 decisions, including 4,745 fills. Additional fixtures cover gaps, ties, stale orders, fees, rejected quantities, conditional orders without ranges, partial sales and changes to still-hidden prices. This checks accounting consistency and deterministic execution under the stated assumptions.

## Compare a strategy with buy and hold

In **Strategy lab**, switch between **Equity**, **Drawdown** and **Exposure**. Inspect each close with the arrow keys. Both rules warm up on the same bars and execute at the next open with the same fee and slippage. The table pairs the worst decline with the first close that regained its prior peak. An open decline ends at the final observation for the duration calculation. The run export includes the full series. A synthetic path illustrates mechanics and cannot establish expected investment returns.

## Explore without linking a bank

Open **Fictional demo** at `/demo`. The sample follows Jordan through three monthly closes in CAD. A mismatch holds the rolling budget at the last balanced month. The last update replays the corrected batch. Check for 42 rows, $36,064 in net worth and $2,254.67 in average monthly surplus. Reset goes back to January. Refresh restores the corrected March view. Only **Export scenario** writes a file.

The stress test assumes fixed income and spending, end-of-month saving and a hypothetical return. It searches for the minimum extra take-home pay, to the cent, that covers the dated goals and terminal target. Tax figures are illustrative 2026 Ontario estimates. Investment returns assume external flows at period end. The real calendar also compares scheduled events with posted rows for a followed ledger. Only unique matches with the same account, date, name and amount are confirmed automatically.

In **Cash calendar**, add employer holidays under **Payroll closures** and opt in when editing a positive income event. Each affected occurrence moves to the preceding business day without moving the next scheduled date. In **Portfolio**, try **Returns after deposits and withdrawals**. Enter the account opening value, then one row per valuation with date, closing value and signed external flow. A deposit is positive. Include cash in the valuation and exclude internal trades from external flows.

## Run locally

From this directory with Node 24 and npm, run the following commands. The first build produces the local Worker configuration. Use a fresh local database for the initial schema.

```bash
npm ci
npm run build
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_fuzzy_bruce_banner.sql
npm run dev
```

Open [local sign-in](http://localhost:5173/signin-with-chatgpt?return_to=/) using the development server port. Local sign-in is a simulated identity for development. Keep it on loopback and use fictional data. The Worker expects a trusted authentication gateway that strips incoming identity headers and sets verified user headers. Do not expose a raw Worker publicly or trust user-supplied headers. Hosted identity, deployment credentials and persistent state are deliberately external.

## Verify

```bash
npm run typecheck
npm test
npm run benchmark
```

Tests use synthetic provider responses and local SQLite. [Bank interruption](scripts/test-sync-crash.mjs) kills a separate worker after a durable page write and validates recovery, stale-version rejection and pending settlement. [Simulation interruption](scripts/test-crash.mjs) checks recovery against uninterrupted results. The benchmark verifies equal path output before timing the computation. It excludes network and persistence latency.

## Data boundaries

- **Bank sync** accepts CAD CSV with stable IDs or single-account OFX/QFX. Preview changes, confirm transfers and verify a posted closing balance before moving the ledger into Spending. The first import requires review. File watching is opt-in. Bank and worksheet records are separate.
- **Direct banking** is optional and disabled without provider configuration. The Worker expects PLAID_ENV, PLAID_CLIENT_ID, PLAID_SECRET and a separate BANK_DATA_KEY containing 32 random bytes in base64. Configure them only through a trusted server secret manager and start in Sandbox. Use one institution and CAD only. Direct sync runs on demand or every 15 minutes while visible after you enable automatic checks. Provider fixtures do not certify a production bank connection.
- **Markets** supports the public archive and an optional Alpaca paper connection. Browser-entered paper keys go directly to Alpaca. The optional encrypted recovery record expires in 12 hours and is scoped to the signed-in identity and browser tab. Disconnect on shared devices. Only use test credentials in development. Indicative options can differ from executable quotes.
- **Deployment** uses a private Site with a D1 binding named DB. Configuration here omits the owner-specific project identifier. The GitHub workflow builds and exercises the code without publishing a Site. See [source verification](../docs/RELEASE.md) before promoting a release.

## Link a plan

1. Choose **Bank sync**. Use **Try example** for a fictional ledger, or review and save a CAD statement. A compatible browser can **Link local file** and then **Watch linked file**. The selected file is read every 30 seconds while visible. Changes for the reviewed account names are saved automatically. Keep the same export format, stable IDs and nicknames. Missing lines do not imply deletions. Access ends at refresh. A changed account set, invalid input or a write conflict stops watching.
2. Confirm transfers. For a false match, set a manual category on one of the entries. Check the opening and closing balances against the statement. A changed balance in a checked period or an unresolved transfer in the window puts the projection on hold.
3. Under **Plan from transactions**, select 1, 3 or 6 calendar months. Partial current months are opt-in. Only months with posted activity count. The model excludes future rows, pending holds and paired transfers. Other credits, including refunds and loan proceeds, count as income. Use **Skip in plan** to omit individual entries from the forecast while preserving their statement balances. Review the monthly breakdown to trace each source and compare the change against the original scenario. Inspect monthly totals before treating these averages as repeatable.
4. Select **Link plan**. The private link stores the scenario, goals, calendar and window. It recomputes take-home pay and spending from the ledger on reload and after each publication. Check **View plan**. Edit a copy to pause updates for this session. Unlink to remove the binding. Only an explicit save creates a history entry. The example never writes a link.

The visible tab checks for changes and backs off after errors. Closing the tab stops checks. The separate Go scheduler works with its own PostgreSQL ledger. Neither path authorizes an institution for you. A provider may publish data less frequently than the check interval.

## Monthly review and questions

Open Monthly review or Ask MyFinance. Try a one-off cost, set an annual reserve, check upcoming goals or compare the latest worksheet with the plan. In Spending, edit category budgets or move part of one limit to another. Save the worksheet and plan separately. The 2026 room check requires user-verified room and does not file a return. The offer model distinguishes upfront cash from the tax reduction. [CRA rates](https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html)

The optional [browser model](https://developer.chrome.com/docs/ai/prompt-api) is offered only when already available. It classifies a question into a permitted calculator. All amounts come from deterministic code. The local rules work without the model. Chat and room inputs are transient. They do not write to the bank ledger.

## Investor view

In the terminal, open Investor view. It requests daily BTC/USD, ETH/USD or SOL/USD bars directly from Alpaca and indicative gold or silver snapshots directly from Gold API. Spot prices and ETF shares are separate. A connected paper session unlocks US equity directory lookup, split-adjusted IEX bars and eligible headlines. News and spot quotes check every minute while visible. Reopen or refresh to update daily history. Use up to 30 active streaming equity symbols. Imported date,close files never leave the tab.

Relative changes use the latest bar at or before the calendar cutoff, within seven days, or the previous observation for 1D. A comparison recomputes both curves on their shared dates. Monthly deposits buy fractional shares at each month's first observed close. These are price-only scenarios with no distributions, interest, trading costs or taxes. The live desk remains a separate whole-share equity simulation. No provider order API is called.

### Fractional practice holdings

Investor view has a separate local $10,000 simulated balance for BTC, ETH, SOL, XAU and XAG. It polls public crypto bid and ask snapshots every 10 seconds and indicative metal snapshots every minute while visible. Stale prices block new practice entries. Long positions use eight fractional decimal places and integer-cent accounting. Returns exclude fees, liquidity, spread on metals, tax and custody. Only the separate simulated book is changed. Clear it from Holdings & recent activity on shared devices.

## Practice across devices

Investor view → Practice history. Save online, then check online from the same signed-in account elsewhere. Load saved trades to resume the fractional portfolio. History sync is explicit. A stale or divergent history never replaces another branch. Export before resetting, switching, or clearing an online book. Each book holds up to 3,000 saved events within a 600 KB request. Equity fills are a read-only archive per source and account. Open orders, broker credentials and local CSVs are excluded. The public demo offers file transfer only.

For Canadian instruments use RY.TO or a .V ticker. The TradingView chart is delayed, display only. Optional private directory lookup uses Twelve Data. A personal Alpha Vantage key requests recent daily CAD closes and dividends directly. The key is cleared after use. Unadjusted Canadian daily closes may include splits. Verify corporate actions or import a consistent price series before interpreting returns. Coverage and quotas depend on your provider. The private US view uses IEX for the latest quote, split-adjusted bars and a separate all-adjustments series. Crypto defaults to Alpaca snapshots. Use live book switches both the ladder and practice fills to public Kraken L2 until stopped.

Under Use your own history, select USD or CAD and supply date,close with an optional dividend or adjusted_close column. For cash dividends use split-consistent ex-date cash per share and zero on other dates. The first observation is an opening purchase. Dividends on later dates are reinvested at the closing price, before the next deposit. Fees, taxes and FX effects are excluded. Never combine an adjusted close with a second distribution adjustment.

The Monthly review investment tax worksheet is for 2026 non-registered Ontario capital property planning. Check the linked CRA guidance and original tax slips. The separate simulated accounts never feed the tax worksheet automatically.

### Execution controls

- New buys reserve estimated principal and costs across symbols. A gap cannot spend another order’s hold. Cancel or replace a resting limit in Orders. An accepted edit loses time priority and retains attached exits. Pre-upgrade replay events retain their original funding rules.
- DAY entries expire at the sample end or the scheduled [NYSE core close](https://www.nyse.com/markets/hours-calendars) for 2026–28, including early closes. Expiry is checked on resume. GTC and linked exits can fill outside core hours. There is no halt feed, exchange queue or background matching service.
- In Investor view, select BTC/USD, SOL/USD or ETH/USD and choose Use live book. Each [Kraken update](https://docs.kraken.com/exchange/guides/websockets/book-checksum-v2) requires a valid top-ten CRC. A stale book or disconnect suspends depth fills and requests a new snapshot. Receipt time is used for snapshots without a timestamp. Prices are in millionths of a dollar, sizes in hundred-millionths of a unit. Each simulated order must fit visible size. The ledger replays average price and cash from the recorded ladder. Replayed data is user-controlled and does not prove exchange execution.

## Worksheet recovery

Spending keeps an editable tab-local draft. Loading a different server copy shows the changes before replacing the draft. Keep the local draft to edit from the reviewed version, or export a file before replacing it. Apply new category limits before exporting. An export contains transaction details and should be stored privately.

The server checks the worksheet version on every write. An identical retry with the same request ID and base version can recover the latest successful response. A stale version or different draft returns HTTP 409. Deletion requires the observed version and removes the worksheet payload while retaining a version marker, so a stale client cannot overwrite a recreated worksheet. Clearing all stored data also clears that marker. Older clients must refresh before deleting.

Run `node scripts/check-finance.mjs` from this directory to exercise concurrent saves, replay, deletion, recreation and private workspace isolation against disposable SQLite data.
