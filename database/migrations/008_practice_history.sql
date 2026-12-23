CREATE TABLE practice_history (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  book text NOT NULL CHECK (book IN ('fractional','demo0','demo1','iex0','iex1')),
  version integer NOT NULL CHECK (version > 0),
  payload text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book)
);
