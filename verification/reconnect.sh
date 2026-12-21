#!/bin/bash
# Only for the migrated, disposable GitHub Actions service in this workflow.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${PG_CONTAINER:-}" != ""
test "$(docker inspect -f '{{.Config.Image}}' "$PG_CONTAINER")" = postgres:16-bookworm
export MF_RECONNECT_DIR=$(mktemp -d)
go test -count=1 -v -run '^TestDatabaseReturn$' ./internal/syncer &
client=$!
for i in $(seq 120); do
  if test -f "$MF_RECONNECT_DIR/ready"; then break; fi
  kill -0 "$client"
  sleep 1
done
test -f "$MF_RECONNECT_DIR/ready"
docker stop "$PG_CONTAINER"
trap 'docker start "$PG_CONTAINER" >/dev/null' EXIT
touch "$MF_RECONNECT_DIR/offline"
sleep 2
docker start "$PG_CONTAINER"
trap - EXIT
for i in $(seq 60); do
  if pg_isready -d "$DATABASE_URL"; then break; fi
  sleep 1
done
touch "$MF_RECONNECT_DIR/online"
wait "$client"
