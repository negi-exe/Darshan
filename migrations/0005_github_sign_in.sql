-- GitHub sign-in: sessions, and owners identified by numeric GitHub user id.
-- GitHub's documentation says never to identify people by email or username, because both can change.

-- No released code has written to these tables, so they are rebuilt, not converted.
-- If that is ever untrue, the CHECK fails and the whole migration is undone.
CREATE TABLE migration_guard (existing_rows INTEGER NOT NULL CHECK (existing_rows = 0)) STRICT;
INSERT INTO migration_guard
  SELECT (SELECT count(*) FROM cases) + (SELECT count(*) FROM watchlist_items) + (SELECT count(*) FROM user_rate_limits);
DROP TABLE migration_guard;

-- token_hash is the SHA-256 of the cookie, so a copy of the database cannot be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  user_id    INTEGER NOT NULL CHECK (user_id > 0),
  login      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL CHECK (expires_at > created_at)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_sessions_expires ON sessions (expires_at);

DROP TABLE cases;
CREATE TABLE cases (
  id          TEXT PRIMARY KEY,
  owner_id    INTEGER NOT NULL CHECK (owner_id > 0),
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

CREATE INDEX idx_cases_owner_updated ON cases (owner_id, updated_at DESC);

DROP TABLE watchlist_items;
CREATE TABLE watchlist_items (
  id              TEXT PRIMARY KEY,
  owner_id        INTEGER NOT NULL CHECK (owner_id > 0),
  indicator_type  TEXT NOT NULL CHECK (indicator_type IN ('domain', 'ip', 'asn', 'url', 'hash', 'cve', 'org')),
  indicator_value TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  last_checked_at TEXT,
  UNIQUE (owner_id, indicator_type, indicator_value)
) STRICT;

CREATE INDEX idx_watchlist_items_checked ON watchlist_items (last_checked_at);

CREATE TRIGGER trg_watchlist_limit
BEFORE INSERT ON watchlist_items
WHEN (SELECT count(*) FROM watchlist_items WHERE owner_id = NEW.owner_id) >= 25
BEGIN
  SELECT RAISE(ABORT, 'watchlist is limited to 25 items');
END;

DROP TABLE user_rate_limits;
CREATE TABLE user_rate_limits (
  user_id       INTEGER NOT NULL CHECK (user_id > 0),
  window_start  INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, window_start)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_user_rate_limits_window ON user_rate_limits (window_start);
