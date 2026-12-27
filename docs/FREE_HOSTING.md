# Running the synthetic demos at zero hosting cost

Reviewed 27 December 2026. Provider quotas can change. This is a deployment decision record, not a measurement of any account's eligibility, balance or uptime.

## Keep the stores separate

| Workload | Deployment decision | What visitors experience if it sleeps |
| --- | --- | --- |
| Guest site | Keep the existing site and domains independent of Go. | Budgeting still works. A replay may be unavailable or explicitly historical. |
| [Public replay](sync-pilot.md) | One Go process and a dedicated, disposable PostgreSQL database. Only synthetic input. | A cold start may take longer than the proxy's 5.5-second timeout. |
| [Private sandbox](PRIVATE_SANDBOX.md) | Keep Go and PostgreSQL 16 together on one private Railway service. Preserve its mounted `/data` volume. | No public route. Owner verification is unavailable while stopped. |

### First choice for the existing deployment

[Railway Free](https://docs.railway.com/pricing/free-plan) currently costs $0 and stops services at US$5 of monthly usage. The shared allowance covers one project, up to three services with 0.5 GB RAM each, and one 0.5 GB volume. The two services fit those resource limits on paper. The volume belongs to the private sandbox. A database on another provider has its own limits.

- At trial expiry, select **Free** and redeploy the two existing services once. Confirm the original volume is still attached and the private service still has no domain or TCP proxy. Stop if a card, paid plan or volume deletion is required.
- Track combined CPU, memory, egress and storage in the usage dashboard. At [published rates](https://docs.railway.com/pricing/plans), 0.30 GB average RAM, 0.02 average vCPU, 0.5 GB of storage and 1 GB of outbound traffic would cost about US$3.53 per month. This example is hypothetical. Sustained 0.5 GB RAM alone uses the full US$5. Pause the private fixture first if projected usage approaches the limit.
- Allow [idle sleep](https://docs.railway.com/deployments/serverless). Never ping the demo to keep it awake. The pilot now refreshes on demand. The separate private process still runs recovery work, so measure its usage independently.
- [Aiven Free](https://aiven.io/docs/platform/concepts/service-pricing) can host disposable PostgreSQL, subject to inactivity shutdown and region changes. Check provider notices. If the database disappears, provision a fresh disposable database and verify the migrations and receipt before switching traffic.

## Google alternatives

**Google Starter Tier** is the no-card option to investigate first. [Eligibility](https://docs.cloud.google.com/docs/starter-tier/) requires a personal account, no prior or active paid Cloud Billing account, sufficient activity and a supported location. Confirm the no-cost label for the actual account. Quotas are shared, usage can pause and there is no fixed expiry. The supported region is restricted. Do not assume Canadian data residency.

[Antigravity Apps](https://antigravity.google/docs/apps/) documents prebuilt Go deployments to Cloud Run, up to ten Starter services, one instance per service, scale-to-zero, a single region and Google-hosted URLs. It offers Firebase SQL Connect backed by PostgreSQL. [AI Studio's separate Cloud SQL integration](https://docs.cloud.google.com/sql/docs/postgres/ai-assisted-coding-and-cloud-sql) limits Starter to two database-backed apps with PostgreSQL 18 and 1 GB storage per instance. Neither path demonstrates compatibility with this service's direct PostgreSQL connection, migrations and private volume. Treat the **public pilot only** as a candidate.

**Google AI Pro** includes [US$10 in monthly developer credits](https://developers.google.com/profile/help/benefits?hl=en). Automatic application requires active Cloud Billing and a payment method. [Standard Cloud Run](https://cloud.google.com/run/pricing) can bill for excess usage. Even [spend caps](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps) can leave in-flight charges. Do not enable billing to try Starter or rely on subscription credits as a hard ceiling.

## Acceptance test before changing a pilot host

1. Keep the original service available. Use a separate synthetic database and a host that can securely inject configuration. Stop if secret storage, outbound TLS, migrations or deployment require paid features.
2. Build the same Git revision as the [pilot image](../services/sync/Dockerfile). For prebuilt uploads, include the executable and all ordered SQL files under `migrations/` in the working directory. Set `SYNC_PILOT=1`, the full 40-character `BUILD_SHA` and `DATABASE_URL` privately. Leave `SYNC_LISTEN_ADDR` unset so Go binds the supplied `PORT`.
3. Verify hostname-checked TLS, the session search path, schema creation and the migration advisory lock. Allow three connections per replica and six during replacement. Do not use a transaction pool that loses session state.
4. Check `/readyz` and `/status` after startup, after a long idle period and during concurrent requests. Expect the deployed SHA, two deliveries, two transactions, two ledger events and zero duplicates. Confirm failed refreshes give HTTP 503 and leave the guest app usable.
5. Change only the replay proxy upstream after a successful wake and a rollback rehearsal. Keep the existing domains, private volume and guest data untouched. Revert the upstream if latency, quota, database access or readiness fails.

For a local regression run from `services/sync`, use `go test -race -count=1 -run TestPilot ./cmd/sync`. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include the migration, replay and cleanup test. The concurrency tests use simulated time and need no network.
