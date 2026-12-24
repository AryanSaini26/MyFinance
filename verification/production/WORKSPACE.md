# MyFinance release checks

## What can break?

A goals read can fail while the version list succeeds. A user could then save example goals into a real plan. The workspace distinguishes unavailable, stale, pending and current data. Save is available only after both reads succeed and while the draft is valid. Late reads cannot replace newer responses. A failed refresh leaves the draft visible. Reloading goals asks before replacing it.

A timed-out write can still commit. Check the version history before retrying. An unchanged plan reuses its request ID. The HTTP client does not automatically replay writes. The read and write deadlines are 18 and 45 seconds. These are client limits, not measured service objectives.

## Reproduce

- From the repository root, run `npm ci`, `npm run typecheck`, `npm test`, then `npm run build`. Run the PostgreSQL and Go checks with the disposable setup in [CI](../../.github/workflows/ci.yml).
- From `hosted/`, run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run benchmark`, and `npm run build`. The request tests use fake responses including an invalid error body and an interrupted write.
- From the root with Playwright Chromium installed, run `node verification/demo.cjs`. It checks a repeated delivery, a deep link, a stress scenario, a JSON export, and empty browser storage at desktop and phone widths.
- Run `node verification/export-household.cjs` to compile the fictional household JS and CSS for the portfolio shell. It requires a mount point with ID `household`, the Geist font at `/assets/web-geist.woff2` and the terminal mark at `/terminal/mark.svg`. The build rejects account modules and direct storage or network calls in the bundle.
- In a disposable account, disconnect during a plan load, confirm saving is disabled, then reconnect and retry. Repeat with history unavailable. Check that a current plan can be saved and read on another device and that a competing change requires reloading the parent revision.

## Before handling other people's money data

The hosted workspace and the Go/PostgreSQL service have different storage paths. The [worker recovery drill](../soak/README.md) measures the latter. The public replay, sample quote engine and simulated fills cannot establish live provider reliability or execution quality.

Before broadening access, review account isolation and deletion, exercise backup restoration on the deployed store and establish alert ownership. Measure read and commit latency, conflicts, failed refreshes and time since the last successful sync per provider. Keep balances, transaction descriptions and tokens out of logs. If a provider falls behind, pause ingestion, show the last successful update and reconcile against the last committed cursor before resuming. Require fresh, permissioned data before presenting a live quote. Keep sample feeds and paper orders explicitly labeled.

## First paycheque and plan recovery

Run `npm test` in `hosted/`. The 56-day planner charges move-in costs once, rent on each first of the month and weekly spending from the start date. It assumes debits settle before deposits. A seven-day delay shifts the entire pay schedule. Its 2,000 deterministic schedules are checked against a separate cumulative model, including leap days and simultaneous bills. Use the lowest intraday balance to explain the gap. The closing balance can hide a shortfall on payday.

The restore test runs the actual version route and SQL schema on two SQLite connections in a disposable directory. It interleaves saves, rejects stale parents and conflicting request reuse, backs up the database, restores into another file, compares all 26 rows and issues the next write. The browser test forces a 409 and checks that reviewing history preserves the draft without resubmitting it. This is a local rehearsal. A deployed D1 restore still requires its own isolated target and recovery measurement.

The same planner files ship with both apps. Keep the copies identical and run `npm run test:e2e` from the root. The public portfolio adapts the asset paths and adds a disclosure about aggregate action counts.
