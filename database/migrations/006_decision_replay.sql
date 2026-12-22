-- A revision is one committed write transaction per user. Unlike an identity
-- column, the locked head serializes publications and rolls back with them.
CREATE TABLE replay_heads (
 user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 revision bigint NOT NULL CHECK(revision > 0), writer xid8 NOT NULL, writer_token uuid NOT NULL
);
CREATE TABLE replay_events (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 revision bigint NOT NULL, row_id uuid NOT NULL,
 before_fact jsonb, after_fact jsonb,
 PRIMARY KEY(user_id,revision,row_id)
);
CREATE TABLE replay_reports (
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 request_id uuid NOT NULL, revision bigint NOT NULL,
 period date NOT NULL, currency text NOT NULL, category text NOT NULL,
 limit_cents bigint NOT NULL CHECK(limit_cents>0),
 spent_cents bigint NOT NULL CHECK(spent_cents>=0),
 policy text NOT NULL DEFAULT 'posted-expenses-v1',
 saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(user_id,request_id)
);
CREATE INDEX replay_recent ON replay_reports(user_id,saved_at DESC);

-- Source dates are calendar dates. No merchant text, raw payload or token.
CREATE FUNCTION replay_fact(t transactions) RETURNS jsonb LANGUAGE sql STABLE STRICT AS $$
 SELECT jsonb_build_object(
  'canonical',t.canonical_id,'account',t.account_id,'pair',t.transfer_pair,
  'date',to_char(t.date,'YYYY-MM-DD'),'currency',t.currency,'cents',(100*t.amount)::bigint,
  'category',coalesce(t.category_override_id,t.predicted_category_id),
  'pending',t.pending,'removed',t.removed_at IS NOT NULL)
$$;

CREATE FUNCTION track_replay() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u uuid; k uuid; v bigint; token uuid; old_f jsonb; new_f jsonb;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.user_id<>NEW.user_id OR OLD.id<>NEW.id) THEN
   RAISE EXCEPTION 'Cannot reassign a ledger row';
 END IF;
 IF TG_OP='DELETE' THEN
   u:=OLD.user_id; k:=OLD.id;
   -- A user purge also removes all history. Don't resurrect it.
   IF NOT EXISTS(SELECT 1 FROM users WHERE id=u) THEN RETURN OLD; END IF;
 ELSE u:=NEW.user_id; k:=NEW.id;
 END IF;
 IF TG_OP<>'INSERT' THEN old_f:=replay_fact(OLD); END IF;
 IF TG_OP<>'DELETE' THEN new_f:=replay_fact(NEW); END IF;
 IF old_f IS NOT DISTINCT FROM new_f THEN RETURN NULL; END IF;

 -- A logical restore can reuse the numeric xid of the source cluster.
 -- Use one transaction-local token, including when writing inside a savepoint.
 token:=NULLIF(current_setting('myfinance.replay_writer',true),'')::uuid;
 IF token IS NULL THEN
   token:=gen_random_uuid();
   PERFORM set_config('myfinance.replay_writer',token::text,true);
 END IF;
 SELECT revision INTO v FROM replay_heads
 WHERE user_id=u AND writer=pg_current_xact_id() AND writer_token=token;
 IF NOT FOUND THEN
   INSERT INTO replay_heads AS h (user_id,revision,writer,writer_token)
   VALUES (u,1,pg_current_xact_id(),token)
   ON CONFLICT (user_id) DO UPDATE SET revision=h.revision+1,writer=excluded.writer,writer_token=excluded.writer_token
   RETURNING revision INTO v;
 END IF;
 -- Collapse multiple changes within the same commit to the first and last state.
 INSERT INTO replay_events(user_id,revision,row_id,before_fact,after_fact)
 VALUES (u,v,k,old_f,new_f)
 ON CONFLICT (user_id,revision,row_id) DO UPDATE SET after_fact=excluded.after_fact;
 RETURN NULL;
END $$;
CREATE TRIGGER replay_trace AFTER INSERT OR UPDATE OR DELETE ON transactions
 FOR EACH ROW EXECUTE FUNCTION track_replay();
