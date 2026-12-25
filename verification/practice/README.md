# Verify MyFinance Practice

[Run the simulation](https://aryansaini.dev/myfinance/) · [Read the privacy policy](https://aryansaini.dev/myfinance/privacy/)

This is a reproducible snapshot of the public UI, ledger, quote adapter, Google identity handler and SQLite schema. The client ID is a fixture. The production deployment lives separately from this snapshot and from the private budgeting workspace. This package has no Google account requirement, deployment credentials, real financial data or broker connection.

Use Node 24 or newer. From this directory run:

```sh
npm ci --ignore-scripts
npm test
```

## What to check

* Six 20-day decisions start at $10,000. The old position earns the price change into the next close. A changed position then incurs a fee. The buy-and-hold comparator takes exactly one entry. Every amount is rounded to cents.
* The test enumerates all 127 decision prefixes across 21 cost settings. For each of the 2,667 states, a run with the future tape removed must match a full-tape run. Always investing must equal the benchmark, staying in cash must preserve principal, and journal changes must reconcile.
* The identity tests use an ephemeral signing key and in-memory SQLite. They check audience, issuer, nonce, expiry, account boundaries, two independent sessions, optimistic updates, stale deletes and logout. They do not contact Google. The published handler loads Google's own signing keys.
* A missing RETURNING clause once made a successful update appear to fail. Another early implementation skipped the one-day price move between adjacent periods for the benchmark. The repeat-save and always-invest tests cover those cases.

## Live paper account

[Markets](https://aryansaini.dev/myfinance/#markets) · [Budget](https://aryansaini.dev/myfinance/#budget) · [History](https://aryansaini.dev/myfinance/#history) · [Replay](https://aryansaini.dev/myfinance/#replay)

The worker passes authenticated requests under `/api/practice/` to `practice`, market snapshots under `/api/markets/` to `marketData` and daily replay prices under `/api/closes/` to `dailyCloses`. This directory is a verification package. The site router, fonts, hosting and production credentials live separately.

* The CAD plan includes income, a target, six category limits and dated spending. The USD paper ledger starts with $10,000. Neither balance can fund the other.
* BTC, ETH, SOL, LINK and AVAX stream from Hyperliquid. A separate HTTP request verifies signed-in fills. Kraken spot is a labelled fallback. Never mix a preview from one venue with a fill from another. Quotes expire in 12 seconds. A change over 0.5% or insufficient size rejects the order.
* Long-only fills use integer micro-units, cent rounding, 5 basis points and average cost. This is a teaching model. It omits leverage, funding, latency and queue position. No broker orders or wallet permissions.
* Each owner has a versioned document. A compare-and-swap write avoids lost updates across devices. A retry with the same order ID returns the stored ledger. The small-account design caps history at 1,000 fills, 36 plans and 300 expenses per month. Full-document reads and ledger reconstruction are linear. At higher volume, move fills into an indexed append-only table and checkpoint balances.
* The suite injects market responses and checks duplicate submissions, concurrent writes, stale prices, venue fallback, overspending, attempted short sales, partial exits, 1,000 fills and separate reset scopes. It requires no network after dependency installation.

For the responsive browser suite install Python Playwright with Chromium and run `python scripts/account-ui.py`. Set `CHROMIUM_PATH` for a custom executable. It uses a local request handler and simulated prices. The hosted app separately supports real Google sign-in. Historical market replays stay in the tab. The six-step sample replay has its own save slot.
