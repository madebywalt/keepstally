-- Extra permissions an Owner gives one Viewer. The only one: 'loan_balances', which allows
-- PUT /api/loans/:id/balance and nothing else. Given to nobody at the start. loan_balances rows already record set_by
-- and set_at, so every change says who made it and when.
ALTER TABLE members ADD COLUMN perms TEXT NOT NULL DEFAULT '';
