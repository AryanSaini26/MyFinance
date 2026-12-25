ALTER TABLE sync_state ADD COLUMN dead_lettered_at timestamptz;
UPDATE sync_state SET requested=false, dead_lettered_at=now()
 WHERE failures>=5 AND lease_until IS NULL;
DROP INDEX IF EXISTS sync_recovery;
CREATE INDEX sync_recovery ON sync_state(retry_at)
 WHERE (requested OR lease_until IS NOT NULL) AND failures<5 AND dead_lettered_at IS NULL;
CREATE INDEX sync_poll_due_idx ON sync_state(last_synced_at NULLS FIRST,item_id)
 WHERE NOT requested AND lease_until IS NULL AND failures=0 AND dead_lettered_at IS NULL;
CREATE INDEX sync_dead_idx ON sync_state(dead_lettered_at) WHERE dead_lettered_at IS NOT NULL;
CREATE INDEX auth_attempt_expiry_idx ON auth_attempts(window_start);
