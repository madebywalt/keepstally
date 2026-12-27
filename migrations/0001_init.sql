-- Keeps Tally, phase 1: funds, buildings with one pro forma each, monthly actuals.
-- Actuals are building totals only. No tenant names, contacts, leases or ledgers by person.

CREATE TABLE funds (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  entity      TEXT NOT NULL DEFAULT '',
  started_on  TEXT,
  notes       TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE buildings (
  id            TEXT PRIMARY KEY,
  fund_id       TEXT NOT NULL REFERENCES funds(id),
  name          TEXT NOT NULL,
  -- research buildings are shown on their own and left out of every fund total
  status        TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('research', 'planning', 'in_development', 'stabilizing', 'leased_nnn')),
  acquired_on   TEXT,
  sqft          REAL,
  sort          INTEGER NOT NULL DEFAULT 0,
  plan_json     TEXT,                 -- the plan of record (assumptions); every planned figure is calculated from it
  source_label  TEXT NOT NULL DEFAULT '',
  source_url    TEXT NOT NULL DEFAULT '',
  plan_as_of    TEXT,
  updated_at    TEXT,
  updated_by    TEXT
);

-- Every saved version of a plan.
CREATE TABLE plan_history (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  building_id   TEXT NOT NULL REFERENCES buildings(id),
  plan_json     TEXT NOT NULL,
  source_label  TEXT NOT NULL DEFAULT '',
  source_url    TEXT NOT NULL DEFAULT '',
  saved_at      TEXT NOT NULL,
  saved_by      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX plan_history_building ON plan_history(building_id, saved_at);

-- One row per building per month. NULL means not recorded (never treated as zero).
CREATE TABLE actuals (
  building_id     TEXT NOT NULL REFERENCES buildings(id),
  month           TEXT NOT NULL,      -- YYYY-MM
  rent_charged    REAL,
  rent_collected  REAL,
  taxes           REAL,
  insurance       REAL,
  utilities       REAL,
  management      REAL,
  repairs         REAL,
  other           REAL,
  debt_service    REAL,
  capex           REAL,
  units_leased    INTEGER,
  units_total     INTEGER,
  source          TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'csv', 'keeps_house')),
  updated_at      TEXT,
  updated_by      TEXT,
  PRIMARY KEY (building_id, month)
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings (key, value) VALUES ('keeps_house', 'off');
