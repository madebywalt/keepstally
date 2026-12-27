-- Investor notes, interaction history and tasks (AppFolio IM gap 5). Sent emails join the history from the emails table.
-- Never tax IDs or bank numbers: the Worker refuses text that looks like either.
CREATE TABLE investor_log (
  account_id  INTEGER NOT NULL DEFAULT 1,
  id          TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES investors(id),
  kind        TEXT NOT NULL CHECK (kind IN ('note', 'call', 'meeting', 'email', 'task')),
  on_date     TEXT NOT NULL,
  text        TEXT NOT NULL,
  due_date    TEXT,                       -- tasks only
  done_at     TEXT,                       -- tasks only
  done_by     TEXT,
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX investor_log_account ON investor_log (account_id, investor_id, on_date);
