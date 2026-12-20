# Release checks

The root app and hosted app share a repository. Each builds independently. GitHub Actions runs tests with synthetic data, disposable databases and no live brokerage or bank credentials.

## Verify both targets

1. Follow [local setup](DEVELOPMENT.md) and the [hosted commands](../hosted/README.md) using Node 24. Check the [CI workflow](../.github/workflows/ci.yml) for the exact commands.
2. Run the offline verification commands in the [README](../README.md). The Python reference uses a fixed seed and Decimal arithmetic. No elapsed-time threshold decides correctness.
3. For hosted changes, check that user boundaries, rejected stale writes, interrupted sync, transfer reversal and encrypted session recovery still pass. Run the local D1 schema check with a fresh database.
4. Run optional provider smoke tests separately. Store credentials outside Git. CI uses fixtures and cannot establish market-hours streaming or consent at a real bank.

## Compare source before deployment

The initial import mirrors the application code from the private Site at source revision `ac1d6912270485c601a59073d4942d2216a412b3`. It omits unused scaffolding, credentials, local state and the project identifier. The hosted package adds test commands. The platform owns the private deployment and database.

From a GitHub checkout, compare a separate clean checkout of the private Site before promoting a change. Set SITE_SOURCE to that checkout. An empty diff means the application and tests agree.

```bash
set -eu
: "${SITE_SOURCE:?Set SITE_SOURCE to the private checkout path}"
for part in app finance lib worker db drizzle public scripts; do
  git diff --no-index --exit-code -- "hosted/$part" "$SITE_SOURCE/$part"
done
```

Review configuration changes separately. Keep the deployment's project binding, access policy and secrets on the hosting platform. Apply schema changes through the platform with a recovery plan. Publish privately, record the source revision, then check sign-in, isolated read/write/retry, the bank example, a saved scenario and market recovery after refresh. Roll back the release if these fail.

## Performance interpretation

The Go benchmark in [risk.txt](benchmarks/risk.txt) measures compute on the recorded host. For the hosted model, run `npm run benchmark` from hosted. Two warmups precede ten comparisons. Each full run calculates 2,000 paths for 360 months. A resumed run reuses 1,750 and calculates 250 more under identical assumptions. The test checks exact output equality. Results exclude storage, network, queuing and UI time. They do not measure production latency or throughput.
