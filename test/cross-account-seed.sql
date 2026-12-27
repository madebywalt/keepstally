-- SAMPLE rows for test/cross-account.sh (local D1 only). Two made-up companies, each with one of everything:
-- account 1 ('one') and account 2 ('two'). Both have the investor portal on, one portal investor and one DOCS file.
INSERT INTO accounts (id, name, portal_allowed, created_at) VALUES (2, 'Account 2 (SAMPLE)', 0, '2026-12-21T00:00:00Z');
INSERT INTO funds (account_id, id, name, sort) VALUES (1, 'fund-one', 'Fund One SAMPLE', 1), (2, 'fund-two', 'Fund Two SAMPLE', 1);
INSERT INTO buildings (account_id, id, fund_id, name, status, sort, updated_at, updated_by) VALUES (1, 'bldg-one', 'fund-one', 'B1 SAMPLE', 'stabilizing', 1, 'x', 'x'), (2, 'bldg-two', 'fund-two', 'B2 SAMPLE', 'stabilizing', 1, 'x', 'x');
INSERT INTO actuals (account_id, building_id, month, rent_collected, source, updated_at, updated_by) VALUES (1, 'bldg-one', '2025-12', 100, 'manual', 'x', 'x');
INSERT INTO investors (account_id, id, name, email, kind, created_at, created_by) VALUES (1, 'inv-one-0001', 'Inv One SAMPLE', 'one@example.com', 'individual', 'x', 'x'), (2, 'inv-two-0002', 'Inv Two SAMPLE', 'two@example.com', 'individual', 'x', 'x');
INSERT INTO positions (account_id, id, fund_id, investor_id, class, created_at, created_by) VALUES (1, 'pos-one-0001', 'fund-one', 'inv-one-0001', 'A', 'x', 'x');
INSERT INTO capital_txns (account_id, id, position_id, kind, amount, on_date, source, created_at, created_by) VALUES (1, 'txn-one-0001', 'pos-one-0001', 'contribution', 1000, '2025-01-01', 'SAMPLE', 'x', 'x');
INSERT INTO loans (account_id, id, building_id, lender, original, freq, interest_only, status, sort, updated_at, updated_by) VALUES (1, 'loan-one-0001', 'bldg-one', 'SAMPLE', 1000, 'month', 0, 'active', 0, 'x', 'x');
INSERT INTO emails (account_id, id, fund_id, investor_id, to_email, subject, body, status, created_at, created_by) VALUES (1, 'mail-one-0001', 'fund-one', 'inv-one-0001', 'one@example.com', 's', 'b', 'draft', 'x', 'x');
INSERT INTO documents (account_id, id, fund_id, title, file_key, file_name, mime, size, shared, uploaded_at, uploaded_by) VALUES (1, 'doc-one-00001', 'fund-one', 't', 'doc/1/doc-one-00001', 'f.pdf', 'application/pdf', 1, 1, 'x', 'x');
INSERT INTO users (id, email, created_at) VALUES ('user-one-0001', 'owner-one@example.com', 'x');
INSERT INTO members (account_id, user_id, role, added_at) VALUES (1, 'user-one-0001', 'owner', 'x');
INSERT INTO invites (id, account_id, email, role, token_hash, created_at, created_by, expires_at) VALUES ('invite-one-01', 1, 'new@example.com', 'viewer', 'unsent:x', 'x', 'user-one-0001', '2099-01-01');

INSERT INTO capital_calls (account_id, id, fund_id, call_date, due_date, purpose, total, created_at) VALUES (1, 'call-one-0001', 'fund-one', '2026-01-01', '2026-01-15', '', 5, 'x');
INSERT INTO capital_call_lines (account_id, call_id, position_id, investor_id, amount) VALUES (1, 'call-one-0001', 'pos-one-0001', 'inv-one-0001', 5);
INSERT INTO investor_log (account_id, id, investor_id, kind, on_date, text, created_at) VALUES (1, 'log-one-00001', 'inv-one-0001', 'task', '2026-01-01', 'Call back SAMPLE', 'x');

-- Account 2: one of everything too (ids end in -two / 0002).
INSERT INTO positions (account_id, id, fund_id, investor_id, class, created_at, created_by) VALUES (2, 'pos-two-0002', 'fund-two', 'inv-two-0002', 'A', 'x', 'x');
INSERT INTO capital_txns (account_id, id, position_id, kind, amount, on_date, source, created_at, created_by) VALUES (2, 'txn-two-0002', 'pos-two-0002', 'contribution', 2000, '2025-01-01', 'SAMPLE', 'x', 'x');
INSERT INTO actuals (account_id, building_id, month, rent_collected, source, updated_at, updated_by) VALUES (2, 'bldg-two', '2025-12', 200, 'manual', 'x', 'x');
INSERT INTO loans (account_id, id, building_id, lender, original, freq, interest_only, status, sort, updated_at, updated_by) VALUES (2, 'loan-two-0002', 'bldg-two', 'SAMPLE', 2000, 'month', 0, 'active', 0, 'x', 'x');
INSERT INTO emails (account_id, id, fund_id, investor_id, to_email, subject, body, status, created_at, created_by) VALUES (2, 'mail-two-0002', 'fund-two', 'inv-two-0002', 'two@example.com', 's', 'b', 'draft', 'x', 'x');
INSERT INTO documents (account_id, id, fund_id, title, file_key, file_name, mime, size, shared, uploaded_at, uploaded_by) VALUES (2, 'doc-two-00002', 'fund-two', 't', 'doc/2/doc-two-00002', 'f.pdf', 'application/pdf', 1, 1, 'x', 'x');
INSERT INTO users (id, email, created_at) VALUES ('user-two-0002', 'owner-two@example.com', 'x');
INSERT INTO members (account_id, user_id, role, added_at) VALUES (2, 'user-two-0002', 'owner', 'x');
INSERT INTO invites (id, account_id, email, role, token_hash, created_at, created_by, expires_at) VALUES ('invite-two-02', 2, 'new2@example.com', 'viewer', 'unsent:y', 'x', 'user-two-0002', '2099-01-01');
INSERT INTO capital_calls (account_id, id, fund_id, call_date, due_date, purpose, total, created_at) VALUES (2, 'call-two-0002', 'fund-two', '2026-01-01', '2026-01-15', '', 5, 'x');
INSERT INTO capital_call_lines (account_id, call_id, position_id, investor_id, amount) VALUES (2, 'call-two-0002', 'pos-two-0002', 'inv-two-0002', 5);
INSERT INTO investor_log (account_id, id, investor_id, kind, on_date, text, created_at) VALUES (2, 'log-two-00002', 'inv-two-0002', 'task', '2026-01-01', 'Call back TWO SAMPLE', 'x');
-- The portal: on for both companies; one signed-in investor each (cookie kf_portal = 64 a's for account 1, 64 b's for 2).
UPDATE accounts SET portal_allowed = 1 WHERE id IN (1, 2);
UPDATE investors SET portal_on = 1 WHERE id IN ('inv-one-0001', 'inv-two-0002');
INSERT INTO portal_sessions (token_hash, investor_id, created_at, expires_at, account_id) VALUES ('ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb', 'inv-one-0001', 'x', '2099-01-01', 1), ('a0fab1377f49a759b57f63318262ebe89fabfc990e8e93ceac2984561482b9d4', 'inv-two-0002', 'x', '2099-01-01', 2);
-- Settings (Your company) for both companies, with markers the leak check looks for.
INSERT INTO settings (account_id, key, value) VALUES (1, 'company_profile', '{"phone":"412 555 0101","email":"one-co@example.com","address":"One Co Street SAMPLE"}'), (2, 'company_profile', '{"phone":"412 555 0202","email":"two-co@example.com","address":"Two Co Street SAMPLE"}');
