-- Reconstruct net posted activity by owner and currency from the retained event stream.
-- Cutoffs are inclusive event sequence numbers. Use a consistent database snapshot.
CREATE OR REPLACE FUNCTION ledger_projection(cutoff bigint)
RETURNS TABLE(owner_id uuid, denomination text, net numeric, entries bigint)
LANGUAGE sql STABLE SECURITY INVOKER AS $$
 WITH latest AS (
   SELECT DISTINCT ON (user_id,transaction_id) user_id, transaction_id, currency, amount, state
   FROM ledger_changes WHERE sequence <= cutoff
   ORDER BY user_id,transaction_id,sequence DESC
 )
 SELECT user_id,currency,sum(amount),count(*) FROM latest
 WHERE state NOT IN ('Removed','Pending') GROUP BY user_id,currency
$$;
DO $$
DECLARE
  snap bigint;
BEGIN
 SELECT max(sequence) INTO snap FROM ledger_changes;
 IF snap IS NULL OR EXISTS (
   SELECT 1 FROM ledger_projection(snap) a FULL JOIN (
     SELECT user_id,currency,sum(amount) net,count(*) entries FROM transactions
     WHERE removed_at IS NULL AND NOT pending GROUP BY user_id,currency
   ) b ON (a.owner_id,a.denomination)=(b.user_id,b.currency)
   WHERE (a.net,a.entries) IS DISTINCT FROM (b.net,b.entries)
 ) THEN RAISE EXCEPTION 'ledger projection diverged'; END IF;
END $$;
SELECT 'REBUILT',count(*),sum(entries),sum(net) FROM ledger_projection(9223372036854775807);
