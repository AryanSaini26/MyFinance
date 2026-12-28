-- One row per accepted operation. Reversals append, never alter a posting.
CREATE TABLE bill_events (
  user_id uuid NOT NULL,
  account_id uuid NOT NULL,
  occurrence uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  operation uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('open','adjust','allocate','refund','reverse')),
  unit text NOT NULL CHECK (unit IN ('CAD','USD')),
  posting uuid,
  target uuid,
  request jsonb NOT NULL,
  due bigint NOT NULL CHECK (due BETWEEN 0 AND 9007199254740991),
  unpaid bigint NOT NULL CHECK (unpaid BETWEEN 0 AND due),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, account_id, occurrence, revision),
  UNIQUE (user_id, account_id, operation),
  FOREIGN KEY (account_id,user_id) REFERENCES accounts(id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,account_id,target)
    REFERENCES bill_events(user_id,account_id,operation),
  CHECK ((action IN ('allocate','refund')) = (posting IS NOT NULL)),
  CHECK ((action IN ('reverse','refund')) = (target IS NOT NULL)),
  CHECK ((revision = 1) = (action = 'open'))
);
CREATE INDEX bill_posting_usage ON bill_events (user_id,account_id,posting) WHERE posting IS NOT NULL;
CREATE UNIQUE INDEX bill_reverse_once ON bill_events (user_id,account_id,target) WHERE action='reverse';
