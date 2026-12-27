-- The browser and PostgreSQL sort signed integer cents numerically, keeping
-- repeated values. The owner-scoped account, currency and date bind each
-- fingerprint to one ledger day. Fingerprints remain sensitive metadata.
CREATE FUNCTION statement_posting_version(account uuid, unit text, day date, amounts numeric[])
RETURNS text LANGUAGE SQL STABLE STRICT AS $$
  SELECT encode(sha256(convert_to(
    'postings.v2|' || account::text || '|' || unit || '|' ||
    to_char(day, 'YYYY-MM-DD') || '|' ||
    string_agg(trunc(amount * 100)::text, ',' ORDER BY amount),
    'UTF8')), 'hex')
  FROM unnest(amounts) AS entries(amount)
$$;

-- Legacy reviews are still readable, but lack the detailed evidence needed
-- to classify a v2 case. Keep their history out of the active review chain.
ALTER TABLE statement_reviews ADD COLUMN comparison_scope text
  CHECK (comparison_scope ~ '^[a-f0-9]{64}$');
CREATE INDEX statement_review_history ON statement_reviews
  (user_id, account_id, source_day, comparison_scope, created_at DESC)
  WHERE comparison_scope IS NOT NULL;
