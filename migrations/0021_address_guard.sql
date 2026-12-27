-- Account 1 never gets an own address; it stays on app.keepstally.com and my.keepstally.com until
-- he says otherwise. The code refuses it too; these make the database refuse it.
CREATE TRIGGER accounts_slug_not_1_ins BEFORE INSERT ON accounts WHEN NEW.id = 1 AND NEW.slug IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'account 1 has no own address'); END;
CREATE TRIGGER accounts_slug_not_1_upd BEFORE UPDATE OF slug ON accounts WHEN NEW.id = 1 AND NEW.slug IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'account 1 has no own address'); END;
-- Close tells the sign-up service to stop billing. NULL while not yet told; the daily run retries.
ALTER TABLE accounts ADD COLUMN cancel_sent_at TEXT;
