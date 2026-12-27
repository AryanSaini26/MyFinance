-- Review annotations are separate from postings. Retain the evidence fingerprint
-- and the decision trail, never a statement file or transaction description.
CREATE TABLE statement_reviews (
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  source_day date NOT NULL,
  evidence text NOT NULL CHECK (evidence ~ '^[a-f0-9]{64}$'),
  revision integer NOT NULL CHECK (revision > 0),
  operation uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('delay','unresolved','correction','undo')),
  decision text NOT NULL CHECK (decision IN ('open','delay','unresolved','correction')),
  undo_to integer NOT NULL CHECK (undo_to >= 0 AND undo_to < revision),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, account_id, source_day, evidence, revision),
  UNIQUE (user_id, account_id, operation),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE CASCADE
);
