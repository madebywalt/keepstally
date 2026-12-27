-- Investors and capital accounts, and the nightly Keeps House sync.
-- Real investor names, amounts and shares live only here, never in the repo.

-- Which Keeps House records belong to each building (Keeps House owner key and rent property name).
ALTER TABLE buildings ADD COLUMN kh_owner TEXT;
ALTER TABLE buildings ADD COLUMN kh_property TEXT;

CREATE TABLE investors (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT,
  kind        TEXT NOT NULL DEFAULT 'individual' CHECK (kind IN ('individual', 'entity', 'gp')),
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL DEFAULT ''
);

-- A position: one investor in one fund, in one class. Class GP is the sponsor's own capital (contributed property).
CREATE TABLE positions (
  id            TEXT PRIMARY KEY,
  fund_id       TEXT NOT NULL REFERENCES funds(id),
  investor_id   TEXT NOT NULL REFERENCES investors(id),
  class         TEXT NOT NULL CHECK (class IN ('A', 'B', 'GP')),
  committed     REAL,
  committed_on  TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exited')),
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  created_by    TEXT NOT NULL DEFAULT ''
);

-- Capital in and out. Every row points at the document or record it came from.
-- kind: contribution (money or property in) or distribution (money out).
-- bucket for distributions: pref (preferred return), capital (return of capital), profit.
CREATE TABLE capital_txns (
  id           TEXT PRIMARY KEY,
  position_id  TEXT NOT NULL REFERENCES positions(id),
  kind         TEXT NOT NULL CHECK (kind IN ('contribution', 'distribution')),
  bucket       TEXT CHECK (bucket IN ('pref', 'capital', 'profit')),
  amount       REAL NOT NULL CHECK (amount > 0),
  on_date      TEXT NOT NULL,
  source       TEXT NOT NULL DEFAULT '',
  source_url   TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  created_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX capital_txns_position ON capital_txns(position_id, on_date);

CREATE TABLE sync_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  source    TEXT NOT NULL,
  ran_at    TEXT NOT NULL,
  ok        INTEGER NOT NULL,
  summary   TEXT NOT NULL DEFAULT ''
);
