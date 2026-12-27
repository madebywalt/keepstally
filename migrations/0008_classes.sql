-- Classes A, A+, B and GP, and GP compensation can be recorded as its own kind of payment.
-- No investor data is loaded yet, so these two empty tables are rebuilt with the new checks.
DROP TABLE IF EXISTS capital_txns;
DROP TABLE IF EXISTS positions;
CREATE TABLE positions (
  id            TEXT PRIMARY KEY,
  fund_id       TEXT NOT NULL REFERENCES funds(id),
  investor_id   TEXT NOT NULL REFERENCES investors(id),
  class         TEXT NOT NULL CHECK (class IN ('A', 'A+', 'B', 'GP')),
  committed     REAL,
  committed_on  TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exited')),
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  created_by    TEXT NOT NULL DEFAULT ''
);
CREATE TABLE capital_txns (
  id           TEXT PRIMARY KEY,
  position_id  TEXT NOT NULL REFERENCES positions(id),
  kind         TEXT NOT NULL CHECK (kind IN ('contribution', 'distribution')),
  bucket       TEXT CHECK (bucket IN ('pref', 'capital', 'profit', 'compensation')),
  amount       REAL NOT NULL CHECK (amount > 0),
  on_date      TEXT NOT NULL,
  source       TEXT NOT NULL DEFAULT '',
  source_url   TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  created_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX capital_txns_position ON capital_txns(position_id, on_date);
