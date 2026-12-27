-- Adds the "Pending Acquisition" status (left out of fund totals, like Research). SQLite can't change a
-- CHECK in place, so the buildings table is rebuilt with the same columns and rows.
PRAGMA defer_foreign_keys = true;
CREATE TABLE buildings_new (
  id            TEXT PRIMARY KEY,
  fund_id       TEXT NOT NULL REFERENCES funds(id),
  name          TEXT NOT NULL,
  -- research and pending buildings are shown on their own and left out of every fund total
  status        TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('research', 'pending', 'planning', 'in_development', 'stabilizing', 'leased_nnn')),
  acquired_on   TEXT,
  sqft          REAL,
  sort          INTEGER NOT NULL DEFAULT 0,
  plan_json     TEXT,
  source_label  TEXT NOT NULL DEFAULT '',
  source_url    TEXT NOT NULL DEFAULT '',
  plan_as_of    TEXT,
  updated_at    TEXT,
  updated_by    TEXT,
  address       TEXT
);
INSERT INTO buildings_new (id, fund_id, name, status, acquired_on, sqft, sort, plan_json, source_label, source_url, plan_as_of, updated_at, updated_by, address)
  SELECT id, fund_id, name, status, acquired_on, sqft, sort, plan_json, source_label, source_url, plan_as_of, updated_at, updated_by, address FROM buildings;
-- Rows that point at buildings are set aside so dropping the old table leaves no dangling links, then put back.
CREATE TABLE tmp_actuals AS SELECT * FROM actuals;
CREATE TABLE tmp_plan_history AS SELECT * FROM plan_history;
DELETE FROM actuals;
DELETE FROM plan_history;
DROP TABLE buildings;
ALTER TABLE buildings_new RENAME TO buildings;
INSERT INTO actuals SELECT * FROM tmp_actuals;
INSERT INTO plan_history SELECT * FROM tmp_plan_history;
DROP TABLE tmp_actuals;
DROP TABLE tmp_plan_history;
