-- Only nonterminal pages live here. Readers consume the published ledger.
CREATE TABLE sync_checkpoints (
  item_id uuid NOT NULL REFERENCES sync_state(item_id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK(page_number BETWEEN 1 AND 99),
  payload bytea NOT NULL,
  staged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (item_id, page_number)
);

CREATE FUNCTION forget_item_checkpoints() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'active' OR NEW.access_token_encrypted IS DISTINCT FROM OLD.access_token_encrypted THEN
    DELETE FROM sync_checkpoints WHERE item_id=NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_sync_checkpoint AFTER UPDATE OF status,access_token_encrypted
ON plaid_items FOR EACH ROW EXECUTE FUNCTION forget_item_checkpoints();
