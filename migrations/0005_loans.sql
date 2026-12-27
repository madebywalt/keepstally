-- Loans: Keeps Tally is the source of truth for debt. Columns use common loan fields (ids,
-- rate as a percent, payment per freq) so other tools can read this table directly.
-- Each loan belongs to exactly one building or to the fund itself. Keep these column names stable.
CREATE TABLE loans (
  id             TEXT PRIMARY KEY,
  building_id    TEXT REFERENCES buildings(id),
  fund_id        TEXT REFERENCES funds(id),
  lender         TEXT,
  kind           TEXT,                 -- mortgage, private, seller, bridge, ...
  original       REAL,
  balance        REAL,
  balance_as_of  TEXT,                 -- YYYY-MM-DD
  rate           REAL,                 -- percent, e.g. 7.5
  payment        REAL,                 -- per freq; empty on interest-only loans means balance x rate / 12
  freq           TEXT,                 -- month, quarter, year
  interest_only  INTEGER,              -- 1 or 0
  started        TEXT,
  maturity       TEXT,
  collateral     TEXT,
  position       TEXT,                 -- 1st, 2nd
  guarantor      TEXT,
  status         TEXT,                 -- active, paid_off
  notes          TEXT,
  sort           INTEGER,
  updated_at     TEXT,
  updated_by     TEXT,
  CHECK ((building_id IS NULL) <> (fund_id IS NULL))
);
CREATE INDEX loans_building ON loans(building_id);
CREATE INDEX loans_fund ON loans(fund_id);

-- Every balance update, newest wins on the loan row.
CREATE TABLE loan_balances (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id   TEXT NOT NULL REFERENCES loans(id),
  balance   REAL NOT NULL,
  as_of     TEXT NOT NULL,
  set_at    TEXT NOT NULL,
  set_by    TEXT
);
CREATE INDEX loan_balances_loan ON loan_balances(loan_id, as_of);
