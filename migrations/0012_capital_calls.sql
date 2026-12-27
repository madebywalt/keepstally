-- Capital call notices (AppFolio IM gap 2). The owner enters each investor's amount and the due date; the app drafts one
-- notice per investor in emails. Each notice goes only when he presses its Send. The app never collects money and stores
-- no payment details: notices tell investors to reply for payment instructions.
CREATE TABLE capital_calls (
  account_id  INTEGER NOT NULL DEFAULT 1,
  id          TEXT PRIMARY KEY,
  fund_id     TEXT NOT NULL REFERENCES funds(id),
  call_date   TEXT NOT NULL,
  due_date    TEXT NOT NULL,
  purpose     TEXT NOT NULL DEFAULT '',
  total       REAL NOT NULL,
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL DEFAULT ''
);
CREATE TABLE capital_call_lines (
  account_id  INTEGER NOT NULL DEFAULT 1,
  call_id     TEXT NOT NULL REFERENCES capital_calls(id),
  position_id TEXT NOT NULL REFERENCES positions(id),
  investor_id TEXT NOT NULL REFERENCES investors(id),
  amount      REAL NOT NULL,
  email_id    TEXT,                      -- the drafted notice; NULL when the investor has no email on file
  PRIMARY KEY (call_id, position_id)
);
CREATE INDEX capital_calls_account ON capital_calls (account_id, fund_id);
CREATE INDEX capital_call_lines_account ON capital_call_lines (account_id, call_id);
