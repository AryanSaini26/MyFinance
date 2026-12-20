# MyFinance · Hosted workspace

This directory contains the application deployed as a private Site. It has its own lockfile, Worker entrypoint and D1 schema. The source includes the interactive forecast, CAD statement reconciliation, Alpaca paper market data and browser-only practice ledger. It never places broker orders.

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

- **Bank sync** accepts CAD CSV with stable IDs or single-account OFX/QFX. Preview changes, confirm transfers and verify a posted closing balance before moving the ledger into Spending. The file picker never silently saves an import. Bank and worksheet records are separate.
- **Direct banking** is optional and disabled without provider configuration. The Worker expects PLAID_ENV, PLAID_CLIENT_ID, PLAID_SECRET and a separate BANK_DATA_KEY containing 32 random bytes in base64. Configure them only through a trusted server secret manager and start in Sandbox. Use one institution and CAD only. Direct sync is on demand. Provider fixtures do not certify a production bank connection.
- **Markets** supports the public archive and an optional Alpaca paper connection. Browser-entered paper keys go directly to Alpaca. The optional encrypted recovery record expires in 12 hours and is scoped to the signed-in identity and browser tab. Disconnect on shared devices. Only use test credentials in development. Indicative options can differ from executable quotes.
- **Deployment** uses a private Site with a D1 binding named DB. Configuration here omits the owner-specific project identifier. The GitHub workflow builds and exercises the code without publishing a Site. See [source verification](../docs/RELEASE.md) before promoting a release.
