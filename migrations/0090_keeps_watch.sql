-- Keeps Watch sign-in (test copy first; off unless KEEPS_WATCH is "on"). A session made through Keeps Watch keeps
-- Keeps Watch's session id, so Keeps Tally can ask whether it has ended (person removed, signed out everywhere).
ALTER TABLE user_sessions ADD COLUMN kw_session_id TEXT;
ALTER TABLE user_sessions ADD COLUMN kw_checked_at TEXT;
