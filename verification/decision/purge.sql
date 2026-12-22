-- Run only on a dedicated test database with migrations 001 through 007.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='60s';
DO $$
DECLARE
 u uuid:=gen_random_uuid(); guard uuid:=gen_random_uuid(); started timestamptz;
 idx boolean; trial int; ms numeric; write_ms numeric;
BEGIN
 IF current_database()<>'myfinance_test' OR EXISTS (SELECT 1 FROM users) THEN RAISE EXCEPTION 'empty test database only'; END IF;
 DROP INDEX IF EXISTS ledger_changes_transaction_idx;
 FOR trial IN 1..6 LOOP
 TRUNCATE users CASCADE;
 idx:=trial IN(2,3,6);
 IF idx THEN CREATE INDEX ledger_changes_transaction_idx ON ledger_changes(transaction_id); END IF;
 INSERT INTO users(id,email,password_hash) VALUES(guard,'guard@example.invalid','dummy'),(u,'remove@example.invalid','dummy');
 INSERT INTO accounts(id,user_id,name,type,currency) SELECT id,id,'sample','checking','CAD' FROM users;
 INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount) VALUES(guard,guard,'manual','guard','2026-11-01','CAD',-1);
 started:=clock_timestamp();
 INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount)
 SELECT u,u,'manual','sample','2026-11-01','CAD',-1 FROM generate_series(1,5000);
 write_ms:=round(extract(epoch FROM clock_timestamp()-started)*1000,2);
 ANALYZE ledger_changes;
 started:=clock_timestamp();
 DELETE FROM users WHERE id=u;
 ms:=round(extract(epoch FROM clock_timestamp()-started)*1000,2);
 IF (SELECT count(*) FROM replay_events)<>1 OR (SELECT count(*) FROM ledger_changes)<>1 OR
   NOT EXISTS(SELECT 1 FROM transactions WHERE user_id=guard) OR EXISTS(SELECT 1 FROM replay_events WHERE user_id=u)
 THEN RAISE EXCEPTION 'tenant purge mismatch'; END IF;
 RAISE NOTICE 'trial % indexed % insert_ms % delete_ms %',trial,idx,write_ms,ms;
 IF idx THEN DROP INDEX ledger_changes_transaction_idx; END IF;
 END LOOP;
END $$;
ROLLBACK;
