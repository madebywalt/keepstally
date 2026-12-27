-- Who asked: IP and a short user-agent on sign-in and download events.
ALTER TABLE portal_log ADD COLUMN ip TEXT;
ALTER TABLE portal_log ADD COLUMN ua TEXT;
