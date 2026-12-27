-- 0020 (Create account; applied only when Create account opens, after 0018_fund_classes and 0019_company_state). Accounts made by the shared Keeps sign-up service carry their paid period.
-- Cancel rule (Keeps House Terms): cancel any time, access lasts to the end of the paid period, no refund for part of a
-- period. Access is open while plan_status is 'exempt' or 'past_due' (Stripe still retrying), or paid_through is today or
-- later; 'canceled' only stops renewal. Once Stripe gives up ('lapsed', or 'canceled' past paid_through) the Owner sees only
-- the payment page and the data download, staff pages close, my. stays open for investors, and nothing is deleted.
ALTER TABLE accounts ADD COLUMN plan_status TEXT NOT NULL DEFAULT 'exempt' CHECK (plan_status IN ('exempt', 'active', 'canceled', 'past_due', 'lapsed', 'closed'));
ALTER TABLE accounts ADD COLUMN paid_through TEXT;           -- YYYY-MM-DD, the last day of the paid period
ALTER TABLE accounts ADD COLUMN signup_ref TEXT;             -- the sign-up service's id for this account (makes provisioning safe to repeat)
CREATE UNIQUE INDEX accounts_signup_ref ON accounts (signup_ref) WHERE signup_ref IS NOT NULL;
-- Price: the sign-up service sends the final monthly amount after offers; Tally only shows it, never charges.
ALTER TABLE accounts ADD COLUMN billed_cents INTEGER CHECK (billed_cents IS NULL OR billed_cents >= 0);
-- Close: data stays while the account is open. When the Owner closes it, staff pages and
-- the investor portal close at once, the Owner can still download everything, and the data is deleted within 30 days
-- (docs/delete-closed-company.md). Backups can keep it up to 30 more days.
ALTER TABLE accounts ADD COLUMN closed_at TEXT;
-- Billing order: the sign-up service sends a whole number that only goes up per signup_ref; an older
-- message never undoes a newer one.
ALTER TABLE accounts ADD COLUMN billing_seq INTEGER NOT NULL DEFAULT 0;
-- The daily delete (deleteClosedAccount): counts only, never records, names or amounts.
CREATE TABLE deletions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id  INTEGER NOT NULL,
  closed_at   TEXT NOT NULL,
  deleted_at  TEXT NOT NULL,
  before_json TEXT NOT NULL,   -- {"table": rows, ...} for that account, before
  after_json  TEXT NOT NULL,   -- the same, after (all 0)
  docs_keys   INTEGER NOT NULL -- DOCS keys deleted under doc/<id>/
);
-- Company addresses: <slug>.keepstally.com for staff, my-<slug>.keepstally.com for investors. Unique; reserved names
-- (app, my, www, api, admin, mail, investors, and anything starting with my-) are refused in the code. Account 1 has none.
ALTER TABLE accounts ADD COLUMN slug TEXT;
CREATE UNIQUE INDEX accounts_slug ON accounts (slug) WHERE slug IS NOT NULL;
