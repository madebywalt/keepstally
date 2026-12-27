-- GAP 8: each fund has its own classes. Gap 8 goes first; Create account's migration is 0019.
-- 1. fund_classes: a fund's class list. Every existing fund gets the four classes it uses today (A, A+, B, GP), so nothing
--    changes for the original four-class fund. The class settings (preferred return rate, compounding, schedule) live in the fund's terms.
-- 2. positions is rebuilt without the fixed class list (A, A+, B, GP); every row is copied unchanged. The server now checks
--    each position's class against its fund's fund_classes rows.
PRAGMA defer_foreign_keys = true;
CREATE TABLE fund_classes (
  account_id INTEGER NOT NULL,
  fund_id    TEXT NOT NULL REFERENCES funds(id),
  code       TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 8),
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('preferred', 'common', 'gp')),
  sort       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, fund_id, code)
);
INSERT INTO fund_classes (account_id, fund_id, code, name, kind, sort)
  SELECT f.account_id, f.id, c.code, c.name, c.kind, c.sort FROM funds f
  JOIN (SELECT 'A' AS code, 'Class A' AS name, 'preferred' AS kind, 1 AS sort UNION ALL SELECT 'A+', 'Class A+', 'preferred', 2
        UNION ALL SELECT 'B', 'Class B', 'common', 3 UNION ALL SELECT 'GP', 'GP', 'gp', 4) c;
CREATE TABLE positions_new (
  id            TEXT PRIMARY KEY,
  fund_id       TEXT NOT NULL REFERENCES funds(id),
  investor_id   TEXT NOT NULL REFERENCES investors(id),
  class         TEXT NOT NULL CHECK (length(class) BETWEEN 1 AND 8),
  committed     REAL,
  committed_on  TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exited')),
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  created_by    TEXT NOT NULL DEFAULT '',
  account_id    INTEGER NOT NULL DEFAULT 1
);
-- The rows that point at positions are set aside and put back unchanged (the same way 0004 rebuilt buildings).
CREATE TABLE tmp_capital_txns AS SELECT * FROM capital_txns;
CREATE TABLE tmp_capital_call_lines AS SELECT * FROM capital_call_lines;
DELETE FROM capital_call_lines;
DELETE FROM capital_txns;
INSERT INTO positions_new (id, fund_id, investor_id, class, committed, committed_on, status, notes, created_at, created_by, account_id)
  SELECT id, fund_id, investor_id, class, committed, committed_on, status, notes, created_at, created_by, account_id FROM positions;
DROP TABLE positions;
ALTER TABLE positions_new RENAME TO positions;
CREATE INDEX positions_acct ON positions(account_id);
INSERT INTO capital_txns SELECT * FROM tmp_capital_txns;
INSERT INTO capital_call_lines SELECT * FROM tmp_capital_call_lines;
DROP TABLE tmp_capital_txns;
DROP TABLE tmp_capital_call_lines;
