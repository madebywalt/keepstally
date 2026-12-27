-- Hosted accounts.
-- One shared database. Every customer row carries account_id. The owner's existing data becomes account 1.
-- Owner sign-in tables are separate from the investor portal's tables, so the two kinds of session never cross.

CREATE TABLE accounts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  portal_allowed INTEGER NOT NULL DEFAULT 0,   -- investor portal: off until the owner turns it on for this account
  created_at     TEXT NOT NULL
);
INSERT INTO accounts (id, name, portal_allowed, created_at) VALUES (1, 'Account 1', 1, '2026-12-21T00:00:00Z');

CREATE TABLE users (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,              -- lower case
  name       TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE members (
  account_id INTEGER NOT NULL,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('owner', 'viewer')),
  added_at   TEXT NOT NULL,
  PRIMARY KEY (account_id, user_id)
);
CREATE TABLE user_codes (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  tries      INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);
CREATE INDEX user_codes_user ON user_codes(user_id, created_at);
CREATE TABLE user_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen  TEXT
);
CREATE INDEX user_sessions_user ON user_sessions(user_id);
CREATE TABLE user_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT,
  account_id INTEGER,
  event      TEXT NOT NULL,
  detail     TEXT,
  ip         TEXT,
  ua         TEXT,
  at         TEXT NOT NULL
);
CREATE TABLE invites (
  id          TEXT PRIMARY KEY,
  account_id  INTEGER NOT NULL,
  email       TEXT NOT NULL,
  name        TEXT,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'viewer')),
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,             -- 7 days
  sent_at     TEXT,                      -- sent only when the owner presses Send
  used_at     TEXT
);

-- account_id on every customer table. Existing rows default to account 1.
ALTER TABLE funds          ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE buildings      ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE actuals        ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE plan_history   ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE loans          ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE loan_balances  ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE investors      ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE positions      ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE capital_txns   ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE documents      ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE emails         ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sync_log       ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE portal_codes   ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE portal_sessions ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE portal_log     ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1;

-- Settings: the key becomes unique per account.
CREATE TABLE settings_new (account_id INTEGER NOT NULL DEFAULT 1, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (account_id, key));
INSERT INTO settings_new (account_id, key, value) SELECT 1, key, value FROM settings;
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;

CREATE INDEX funds_acct ON funds(account_id);
CREATE INDEX buildings_acct ON buildings(account_id);
CREATE INDEX actuals_acct ON actuals(account_id);
CREATE INDEX loans_acct ON loans(account_id);
CREATE INDEX investors_acct ON investors(account_id);
CREATE INDEX investors_acct_email ON investors(account_id, email);
CREATE INDEX positions_acct ON positions(account_id);
CREATE INDEX capital_txns_acct ON capital_txns(account_id);
CREATE INDEX documents_acct ON documents(account_id);
CREATE INDEX emails_acct ON emails(account_id);
