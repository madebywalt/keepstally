-- Suspended company. Keeps Watch sends
-- company_states on pass/redeem and sessions/check. Tally saves the last known state per account. No field, an unknown
-- state or no answer changes nothing; never had a state means active. Account 1 is never suspended.
-- (Create account's migration becomes 0020_account_billing.)
ALTER TABLE accounts ADD COLUMN kw_state TEXT CHECK (kw_state IS NULL OR kw_state IN ('active', 'suspended'));
ALTER TABLE accounts ADD COLUMN kw_state_note TEXT;
ALTER TABLE accounts ADD COLUMN kw_state_at TEXT;
