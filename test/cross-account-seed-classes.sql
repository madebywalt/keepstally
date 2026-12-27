-- Gap 8 class rows for the two SAMPLE companies (run after the seed, once migration 0018 has made fund_classes).
-- Each company has its own class names, so a leak of fund_classes across companies is caught by the marker check.
INSERT INTO fund_classes (account_id, fund_id, code, name, kind, sort) VALUES
  (1, 'fund-one', 'A', 'One Class SAMPLE', 'preferred', 1), (1, 'fund-one', 'GP', 'GP', 'gp', 2),
  (2, 'fund-two', 'A', 'Two Class SAMPLE', 'preferred', 1), (2, 'fund-two', 'GP', 'GP', 'gp', 2);
-- Company addresses: account 2 gets two-co in section 8 of cross-account.sh (a company with its own address opens only there).
