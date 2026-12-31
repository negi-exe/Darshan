-- Watchlist: up to 25 items per owner, checked daily.

CREATE TABLE watchlist_items (
  id              TEXT PRIMARY KEY,
  owner_email     TEXT NOT NULL CHECK (owner_email = lower(owner_email) AND owner_email LIKE '%_@_%'),
  indicator_type  TEXT NOT NULL CHECK (indicator_type IN ('domain', 'ip', 'asn', 'url', 'hash', 'cve', 'org')),
  indicator_value TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  last_checked_at TEXT,
  UNIQUE (owner_email, indicator_type, indicator_value)
) STRICT;

CREATE INDEX idx_watchlist_items_checked ON watchlist_items (last_checked_at);

CREATE TRIGGER trg_watchlist_limit
BEFORE INSERT ON watchlist_items
WHEN (SELECT count(*) FROM watchlist_items WHERE owner_email = NEW.owner_email) >= 25
BEGIN
  SELECT RAISE(ABORT, 'watchlist is limited to 25 items');
END;

-- The last known state, compared with the next check.
CREATE TABLE watchlist_snapshots (
  item_id      TEXT NOT NULL REFERENCES watchlist_items (id) ON DELETE CASCADE,
  check_kind   TEXT NOT NULL CHECK (check_kind IN ('dns', 'certificates', 'kev')),
  state_json   TEXT NOT NULL CHECK (json_valid(state_json)),
  source_url   TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  PRIMARY KEY (item_id, check_kind)
) STRICT;

CREATE TABLE watchlist_changes (
  id          TEXT PRIMARY KEY,
  item_id     TEXT NOT NULL REFERENCES watchlist_items (id) ON DELETE CASCADE,
  check_kind  TEXT NOT NULL CHECK (check_kind IN ('dns', 'certificates', 'kev')),
  before_json TEXT NOT NULL CHECK (json_valid(before_json)),
  after_json  TEXT NOT NULL CHECK (json_valid(after_json)),
  source_url  TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  seen_at     TEXT
) STRICT;

CREATE INDEX idx_watchlist_changes_item ON watchlist_changes (item_id, detected_at DESC);
