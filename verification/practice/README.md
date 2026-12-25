# Verify MyFinance Practice

[Run the simulation](https://aryansaini.dev/myfinance/) · [Read the privacy policy](https://aryansaini.dev/myfinance/privacy/)

This is a reproducible snapshot of the public simulator’s engine, its Google identity and persistence handler, and the SQLite tables it uses. The client ID is a fixture. The production deployment lives separately from this snapshot and from the private budgeting workspace. This package has no Google account requirement, deployment credentials, real financial data or broker connection.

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

This is a deterministic teaching exercise. It models neither a live market nor actual investment returns.
