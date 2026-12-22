-- Cascade deletion of a tenant also checks ledger_changes once per transaction.
-- The existing (user_id, sequence) index cannot serve these FK lookups.
CREATE INDEX ledger_changes_transaction_idx ON ledger_changes(transaction_id);
