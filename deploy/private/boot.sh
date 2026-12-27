#!/bin/bash
set -Eeuo pipefail
umask 077
# Reject an ephemeral Railway filesystem. No runtime configuration from a pilot
# or hosted provider may be used by the private fixture.
[[ -z "${RAILWAY_PROJECT_ID:-}" || "${RAILWAY_VOLUME_MOUNT_PATH:-}" == /data ]] || {
  echo "Attach the private service volume at /data first" >&2
  exit 1
}
export PGDATA=/data/pg16 PGHOST=/var/run/postgresql PGDATABASE=myfinance
unset PGUSER PGPASSWORD PGPORT DATABASE_CA_PEM SYNC_PILOT SYNC_OPERATOR_SECRET OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
install -d -m 755 /data
install -d -o postgres -g postgres -m 700 "$PGDATA"
install -d -o postgres -g postgres -m 755 "$PGHOST"
if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  gosu postgres initdb --auth-local=peer --auth-host=scram-sha-256 --encoding=UTF8 --locale=C -D "$PGDATA" >/dev/null
fi
gosu postgres postgres -D "$PGDATA" -k "$PGHOST" -h '' \
  -c shared_buffers=24MB -c max_connections=20 -c max_wal_size=96MB -c min_wal_size=32MB &
pg=$!
worker=''
stop() {
  trap - EXIT INT TERM
  if [[ -n "$worker" ]]; then
    kill -TERM "$worker" 2>/dev/null || :
    wait "$worker" || :
  fi
  kill -INT "$pg" 2>/dev/null || :
  wait "$pg" || :
}
trap stop EXIT
trap 'exit 0' INT TERM
for i in {1..60}; do
  gosu postgres pg_isready -q -d postgres && break
  sleep 1
done
admin() { gosu postgres psql -XqAt -v ON_ERROR_STOP=1 -d postgres "$@"; }
admin <<'SQL'
SELECT 'CREATE ROLE mfapp LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='mfapp') \gexec
SELECT 'CREATE DATABASE myfinance OWNER mfapp' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='myfinance') \gexec
SQL
app() { gosu mfapp psql -XqAt -v ON_ERROR_STOP=1 "$@"; }
app -c 'CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())'
for f in /migrations/*.sql; do
  name=$(basename "$f")
  hash=$(sha256sum "$f" | cut -d' ' -f1)
  old=$(app -c "SELECT checksum FROM schema_migrations WHERE name='$name'")
  if [[ -z "$old" ]]; then
    app -1 -f "$f" -c "INSERT INTO schema_migrations(name,checksum) VALUES('$name','$hash')" >/dev/null
  elif [[ "$old" != "$hash" ]]; then
    echo "Migration checksum mismatch" >&2
    exit 1
  fi
done
app -1 -f /opt/private/fixture.sql >/dev/null
for key in bearer token; do
  if [[ ! -s "/data/$key" ]]; then
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "/data/$key.new"
    mv "/data/$key.new" "/data/$key"
  fi
done
export SYNC_SERVICE_SECRET TOKEN_ENCRYPTION_KEY
SYNC_SERVICE_SECRET=$(cat /data/bearer)
TOKEN_ENCRYPTION_KEY=$(cat /data/token)
# The URL is local. The driver uses the Unix socket and peer authentication.
export DATABASE_URL='postgres://mfapp@localhost/myfinance?sslmode=disable&host=/var/run/postgresql'
export PLAID_MODE=mock SYNC_POLL_MINUTES=0 SYNC_RECOVERY_WORKERS=1 SYNC_LISTEN_ADDR="[::]:8080"
gosu mfapp mf-sync &
worker=$!
for i in {1..45}; do
  curl -fsS --max-time 2 http://127.0.0.1:8080/readyz >/dev/null 2>&1 && break
  sleep 1
done
bash /opt/private/verify.sh
wait -n "$worker" "$pg"
exit 1
