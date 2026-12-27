-- Staff access from Keeps Watch. A person an owner added in Keeps Watch, with Keeps Tally
-- among their apps, gets a membership here on their first Keeps Watch sign-in. Those rows are marked, so they only
-- ever sign in through Keeps Watch (never by emailed code) and are re-checked on every sign-in.
ALTER TABLE members ADD COLUMN source TEXT;      -- 'keepswatch' for rows made from Keeps Watch; NULL for invites here
ALTER TABLE members ADD COLUMN kw_company TEXT;  -- the Keeps Watch company id that let them in
