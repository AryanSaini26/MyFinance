# Synthetic sync pilot

Use one Go replica and a dedicated, disposable PostgreSQL database. No web process, volume, scheduler or bank credentials are needed. Choose a [capped hosting plan](FREE_HOSTING.md). Idle replicas can sleep. There is no periodic replay or external keep-alive.

## Deploy

1. Build from the repository root with `docker build -f services/sync/Dockerfile -t myfinance-sync .`. Keep the image entrypoint and working directory. For Railway, select that Dockerfile and leave the root directory at the repository root.
2. Set `SYNC_PILOT=1`, a private `DATABASE_URL` with permission to create a schema, and the full Git revision in `BUILD_SHA` if the host does not supply `RAILWAY_GIT_COMMIT_SHA`. Remote connections require hostname-verified TLS. For a private CA, provide its PEM in `DATABASE_CA_PEM` with real newlines. Use a direct database endpoint that preserves the session search path. The pool opens at most three connections per replica, including probes. Allow six during replacement.
3. Route to `PORT` (default 8080). Give startup at least 90 seconds. Require HTTP 200 from `/readyz` before switching traffic, then verify `/status` reports the expected SHA and a current check. `/healthz` tests process liveness. Setting a private `SYNC_SERVICE_SECRET` of at least 32 characters enables bearer-protected `/metrics`. Leave it unset to omit that route.

## Read the receipt

At startup and on the first status request after the receipt reaches 15 minutes, Go creates a synthetic tenant, delivers the same mock page twice through the normal sync service, verifies the committed cursor and released lease, then deletes the tenant. A successful receipt requires two publications, two distinct transactions, two ledger events and zero duplicate provider IDs. The next run cleans up interrupted fixtures older than an hour.

`GET /status` serves a fresh result from memory. If it is missing or 15 minutes old, concurrent visitors share one check per replica. Verification gets four seconds. Each request waits at most 4.5 seconds so slow cleanup can finish separately. A client disconnect affects only that caller. Startup verification still runs before the service listens, so a cold boot can exceed the public proxy deadline.

A failed check clears the cached receipt and starts a 30-second cooldown. A timeout, a failed check or a request during cooldown returns HTTP 503 without old counts. The next request after cooldown can retry. The public site may separately retain a dated historical sample.

`p95_ms` is the nearest-rank latency of up to 128 recent successful sync calls on this process, in whole milliseconds. `samples` gives the count. `uptime_seconds` measures process age. This check covers direct replay only. No customer activity, queue health or historical availability can be inferred.

## Recovery

The image includes ordered SQL migrations. Startup takes a transaction-scoped advisory lock, checks the applied names and checksums in `myfinance_pilot`, and applies the remaining SQL atomically. Keep future migrations transactional and schema-relative. Failed migrations roll back and a failed first replay prevents serving traffic.

Keep the prior instance available until verification passes. If a later deployment fails, restore the previous image with its matching migration history. A binary older than the schema refuses to start. For a fresh recovery, point that image at an empty disposable database and verify a new receipt before redirecting traffic. Never point the pilot at a user database.
