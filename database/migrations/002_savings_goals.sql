CREATE TABLE savings_goals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 currency text NOT NULL CHECK(currency IN ('CAD','USD')),
 target numeric(18,2) NOT NULL CHECK(target>0),
 due_month date NOT NULL CHECK(extract(day FROM due_month)=1),
 created_at timestamptz NOT NULL DEFAULT now(),
 archived_at timestamptz,
 UNIQUE(id,user_id)
);
CREATE INDEX savings_goals_user_idx ON savings_goals(user_id,currency,due_month) WHERE archived_at IS NULL;
CREATE TABLE goal_contributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 goal_id uuid NOT NULL,
 user_id uuid NOT NULL,
 amount numeric(18,2) NOT NULL CHECK(amount<>0),
 idempotency_key uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(goal_id,user_id) REFERENCES savings_goals(id,user_id) ON DELETE CASCADE,
 UNIQUE(goal_id,idempotency_key)
);
CREATE INDEX goal_contributions_goal_idx ON goal_contributions(goal_id);
