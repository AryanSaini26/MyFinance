CREATE TABLE wealth_versions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency text NOT NULL CHECK(currency IN ('CAD','USD')),
  revision int NOT NULL CHECK(revision > 0),
  request_id uuid NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY(user_id, currency, revision),
  UNIQUE(user_id, currency, request_id)
);

ALTER TABLE sync_state ADD COLUMN fence bigint NOT NULL DEFAULT 0,
 ADD COLUMN lease_until timestamptz,
 ADD COLUMN requested boolean NOT NULL DEFAULT false,
 ADD COLUMN failures integer NOT NULL DEFAULT 0,
 ADD COLUMN retry_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX sync_recovery ON sync_state(retry_at) WHERE requested OR lease_until IS NOT NULL;
CREATE TABLE sync_publications (
  item_id uuid NOT NULL REFERENCES plaid_items(id) ON DELETE CASCADE,
  fence bigint NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  pages integer NOT NULL, added integer NOT NULL, modified integer NOT NULL, removed integer NOT NULL,
  PRIMARY KEY(item_id, fence)
);
