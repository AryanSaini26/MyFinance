ALTER TABLE transactions ADD COLUMN canonical_id uuid;
UPDATE transactions SET canonical_id=id;
ALTER TABLE transactions ALTER COLUMN canonical_id SET NOT NULL, ALTER COLUMN canonical_id SET DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX one_settled_identity ON transactions(user_id,canonical_id) WHERE removed_at IS NULL AND NOT pending;
ALTER TABLE transactions ADD COLUMN transfer_pair uuid;
CREATE INDEX transactions_pairs ON transactions(user_id,transfer_pair) WHERE transfer_pair IS NOT NULL;
CREATE TABLE ledger_changes (
 sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 transaction_id uuid NOT NULL REFERENCES transactions ON DELETE CASCADE,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 old_amount numeric(18,2), amount numeric(18,2) NOT NULL, currency text NOT NULL,
 state text NOT NULL
);
CREATE INDEX change_timeline ON ledger_changes(user_id,sequence DESC);

CREATE FUNCTION record_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND ROW(OLD.amount,OLD.date,OLD.pending,OLD.removed_at IS NULL,OLD.transfer_pair,OLD.category_override_id,OLD.canonical_id,OLD.account_id,OLD.currency,OLD.predicted_category_id,OLD.description)
 IS NOT DISTINCT FROM ROW(NEW.amount,NEW.date,NEW.pending,NEW.removed_at IS NULL,NEW.transfer_pair,NEW.category_override_id,NEW.canonical_id,NEW.account_id,NEW.currency,NEW.predicted_category_id,NEW.description) THEN RETURN NEW; END IF;
 INSERT INTO ledger_changes(user_id,transaction_id,old_amount,amount,currency,state)
 VALUES(NEW.user_id, NEW.id, OLD.amount,NEW.amount,NEW.currency,
 CASE WHEN NEW.removed_at IS NOT NULL THEN 'Removed' WHEN NEW.pending THEN 'Pending'
 WHEN TG_OP='INSERT' THEN 'Posted'
 WHEN OLD.canonical_id<>NEW.canonical_id THEN 'Matched pending'
 WHEN OLD.transfer_pair IS DISTINCT FROM NEW.transfer_pair THEN CASE WHEN NEW.transfer_pair IS NULL THEN 'Unlinked' ELSE 'Transfer' END
 WHEN OLD.category_override_id IS DISTINCT FROM NEW.category_override_id THEN 'Recategorized'
 ELSE 'Corrected' END);
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_trace AFTER INSERT OR UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION record_ledger_change();

-- If provider facts change, restore both original categorizations for review.
CREATE FUNCTION unpair_changed_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.transfer_pair IS NOT NULL AND ROW(OLD.account_id,OLD.currency,OLD.amount,OLD.date,OLD.pending,OLD.removed_at)
 IS DISTINCT FROM ROW(NEW.account_id,NEW.currency,NEW.amount,NEW.date,NEW.pending,NEW.removed_at) THEN
 NEW.transfer_pair:=NULL;
 UPDATE transactions SET transfer_pair=NULL,updated_at=now() WHERE user_id=OLD.user_id AND transfer_pair=OLD.transfer_pair AND id<>OLD.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transfer_invalidation BEFORE UPDATE OF account_id,currency,amount,date,pending,removed_at ON transactions FOR EACH ROW EXECUTE FUNCTION unpair_changed_transfer();

CREATE TABLE simulation_checkpoints (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 run_id uuid NOT NULL DEFAULT gen_random_uuid(),
 parameters jsonb NOT NULL,
 result jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
