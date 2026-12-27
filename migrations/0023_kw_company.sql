-- Open sign-up: each self-serve company keeps its Keeps Watch company id, given by the sign-up service at
-- provisioning, so its people can sign in without the operator adding it to KW_COMPANIES. One account per Keeps Watch company.
-- Account 1 is mapped only by the operator's setting, never here.
ALTER TABLE accounts ADD COLUMN kw_company_id TEXT;
CREATE UNIQUE INDEX accounts_kw_company ON accounts (kw_company_id) WHERE kw_company_id IS NOT NULL;
CREATE TRIGGER accounts_kw_not_1_upd BEFORE UPDATE OF kw_company_id ON accounts WHEN NEW.id = 1 AND NEW.kw_company_id IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'account 1 is mapped by KW_COMPANIES only'); END;
