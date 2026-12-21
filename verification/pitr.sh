#!/bin/bash
# Run as postgres inside an isolated, throwaway container with no mounted PGDATA.
set -euo pipefail
export PATH="/usr/lib/postgresql/16/bin:$PATH"
work=$(mktemp -d)
cd "$work"
mkdir archive
initdb -D source --auth-local=trust --auth-host=reject >/dev/null
echo "listen_addresses=''" >>source/postgresql.conf
echo "unix_socket_directories='$work'" >>source/postgresql.conf
echo "archive_mode=on" >>source/postgresql.conf
echo "archive_command='cp %p $work/archive/%f'" >>source/postgresql.conf
export PGHOST="$work" PGDATABASE=postgres
pg_ctl -D source -l source.log start
psql -v ON_ERROR_STOP=1 -f /fixture.sql > /dev/null
pg_basebackup -D restored --checkpoint=fast -X stream
psql -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE witness(id int primary key);
INSERT INTO witness VALUES (1);
SELECT pg_create_restore_point('before_correction');
DELETE FROM witness;
UPDATE transactions SET amount=amount+1;
SELECT pg_switch_wal();
SQL
pg_ctl -D source -m fast stop
start=$(date +%s%3N)
touch restored/recovery.signal
cat >> restored/postgresql.conf <<CONF
archive_mode=off
restore_command='cp $work/archive/%f %p'
recovery_target_name='before_correction'
recovery_target_action='promote'
CONF
pg_ctl -D restored -l restored.log start || { tail -20 restored.log; exit 1; }
for i in $(seq 60); do
  if test "$(psql -Atc 'select pg_is_in_recovery()')" = f; then break; fi
  sleep 1
done
test "$(psql -Atc 'SELECT id FROM witness')" = 1
test "$(psql -Atc 'SELECT sum(amount) FROM transactions')" = "-2.50"
psql -v ON_ERROR_STOP=1 -f /rebuild.sql
echo "PITR target=before_correction validated_ms=$(( $(date +%s%3N) - start ))"
pg_ctl -D restored -m fast stop
