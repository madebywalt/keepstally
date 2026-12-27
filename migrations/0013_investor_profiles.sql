-- Investor profiles (AppFolio IM gap 4): mailing address, phone, other contacts and how the investor wants to be paid.
-- Never tax IDs or bank numbers: the Worker refuses text that looks like either.
ALTER TABLE investors ADD COLUMN phone TEXT;
ALTER TABLE investors ADD COLUMN addr1 TEXT;
ALTER TABLE investors ADD COLUMN addr2 TEXT;
ALTER TABLE investors ADD COLUMN city TEXT;
ALTER TABLE investors ADD COLUMN region TEXT;
ALTER TABLE investors ADD COLUMN postal TEXT;
ALTER TABLE investors ADD COLUMN country TEXT;
ALTER TABLE investors ADD COLUMN pay_by TEXT;                 -- check, ach, wire or hold (how, never the account)
ALTER TABLE investors ADD COLUMN pay_note TEXT NOT NULL DEFAULT '';
ALTER TABLE investors ADD COLUMN contacts TEXT NOT NULL DEFAULT '[]';   -- [{name, role, email, phone}], at most 6
ALTER TABLE investors ADD COLUMN profile_at TEXT;
ALTER TABLE investors ADD COLUMN profile_by TEXT;
