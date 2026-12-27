# Private Go and PostgreSQL sandbox

This is a small, owner-operated backend for synthetic work. It runs the normal Go service in mock mode with its own PostgreSQL 16 cluster and a single persistent volume. The public website, the public replay pilot and the local Next.js application keep their existing independent stores. The private service has no website or bank connection.

## Deploy and verify

1. In a project with a spare service and one unused volume, add an empty service called `myfinance-private`. Enable Serverless. Attach a fresh volume at `/data`. Do not reuse an existing data directory.
2. Connect this repository at its root on a checked revision of `main`. Use the root Dockerfile and its entrypoint. Leave all public domains and TCP proxies empty. Select no paid add-ons, custom replicas or payment method. Keep the separate replay service on `services/sync/Dockerfile`.
3. Deploy. The startup check prints **Private mock verified** after the database responds, an anonymous reconciliation is denied and an authenticated reconciliation sees three posted entries closing at CAD 1,125.00. Run `bash /opt/private/verify.sh` inside the service to repeat. No bearer is printed. If the volume is absent, the Railway boot stops.
4. For a local check run `docker build -t private-test .` followed by `docker run --rm --network none --memory=480m -v mf-fixture:/data private-test`. Restart against the same volume. The [restart workflow](../.github/workflows/private.yml) also compares the original transaction creation time across starts.

PostgreSQL listens only on the container Unix socket. Local peer authentication maps the unprivileged application user to its database role. The volume holds a database and two generated, owner-only application secrets. Do not print them, put them in a URL or copy them into a browser. Go listens privately on port 8080. Readiness is `GET /readyz`. Data routes require internal service authentication and trust a server-side caller to enforce user identity. Do not attach a public domain. The Next.js UI for saved reviews runs separately with the [local stack](../compose.yaml).

## Limits and recovery

Check the [Railway Free plan](https://docs.railway.com/pricing/free-plan) and workspace usage before each deploy. The target envelope is one service, 0.5 GB RAM and one 0.5 GB volume in the existing project. Compute and storage share a capped allowance with the pilot. A trial can require choosing Free and redeploying at expiry. Treat sleeping, redeploys and credit exhaustion as downtime. No external keepalive. Stop the private fixture first if usage approaches the cap. Never upgrade automatically.

This layout trades availability for small resource usage. A single volume is a failure domain. Rebuild fixtures from source on a fresh volume if necessary. The recovery workflow verifies PostgreSQL dumps on separate clean runners, not a managed backup of this volume. If boot fails, keep the failed volume, check free space and migration checksums, and restore into a separate disposable environment. Do not roll back schema changes by editing checksums. Choose the previous compatible image only after a restore test. See [operating boundaries](RELEASE_BOUNDARY.md).
