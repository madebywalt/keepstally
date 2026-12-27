-- Phase 3: investor portal (read-only, one-time email code), owner-approved emails, document sharing, payout files.
-- Portal access is off for every investor until the owner turns it on, one investor at a time.
ALTER TABLE investors ADD COLUMN portal_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE investors ADD COLUMN portal_on_at TEXT;

-- One-time sign-in codes. Only a hash is kept; a code works once, for 10 minutes, with 5 tries.
CREATE TABLE portal_codes (
  id          TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES investors(id),
  code_hash   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  tries       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX portal_codes_investor ON portal_codes(investor_id, created_at);

-- Signed-in sessions. Only a hash of the cookie is kept.
CREATE TABLE portal_sessions (
  token_hash  TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES investors(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  last_seen   TEXT
);

-- Every portal view, sign-in and download, for the owner.
CREATE TABLE portal_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  investor_id TEXT,
  event       TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  at          TEXT NOT NULL
);
CREATE INDEX portal_log_investor ON portal_log(investor_id, at);

-- Documents shared in the portal. investor_id NULL = every investor in the fund. The file itself is in KV (binding DOCS).
CREATE TABLE documents (
  id          TEXT PRIMARY KEY,
  fund_id     TEXT NOT NULL REFERENCES funds(id),
  investor_id TEXT REFERENCES investors(id),
  title       TEXT NOT NULL,
  file_key    TEXT NOT NULL,
  file_name   TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  shared      INTEGER NOT NULL DEFAULT 0,
  uploaded_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT ''
);

-- Emails to investors. The owner writes or approves each one, then sends it himself; nothing is sent automatically.
CREATE TABLE emails (
  id           TEXT PRIMARY KEY,
  fund_id      TEXT NOT NULL REFERENCES funds(id),
  investor_id  TEXT NOT NULL REFERENCES investors(id),
  to_email     TEXT NOT NULL,
  subject      TEXT NOT NULL,
  body         TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'failed')),
  created_at   TEXT NOT NULL,
  created_by   TEXT NOT NULL DEFAULT '',
  sent_at      TEXT,
  sent_by      TEXT,
  provider_id  TEXT,
  error        TEXT
);
