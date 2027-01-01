-- The watchlist moves from the browser to the database: things checked daily, and pages kept as links.

-- No released code has written to these tables, so they are rebuilt, not converted.
-- If that is ever untrue, the CHECK fails and the whole migration is undone.
CREATE TABLE migration_guard (existing_rows INTEGER NOT NULL CHECK (existing_rows = 0)) STRICT;
INSERT INTO migration_guard
  SELECT (SELECT count(*) FROM watchlist_items) + (SELECT count(*) FROM watchlist_snapshots) + (SELECT count(*) FROM watchlist_changes);
DROP TABLE migration_guard;
DROP TABLE watchlist_changes;
DROP TABLE watchlist_snapshots;
DROP TABLE watchlist_items;

CREATE TABLE watchlist_items (
  id              TEXT PRIMARY KEY,
  owner_id        INTEGER NOT NULL CHECK (owner_id > 0),
  indicator_type  TEXT NOT NULL CHECK (indicator_type IN ('domain', 'cve')),
  indicator_value TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  UNIQUE (owner_id, indicator_type, indicator_value)
) STRICT;

CREATE TRIGGER trg_watchlist_limit
BEFORE INSERT ON watchlist_items
WHEN (SELECT count(*) FROM watchlist_items WHERE owner_id = NEW.owner_id) >= 25
BEGIN
  SELECT RAISE(ABORT, 'watchlist is limited to 25 items');
END;

-- One row per thing to check. state_json is the last answer that worked; a failure only sets problem.
CREATE TABLE watchlist_checks (
  item_id      TEXT NOT NULL REFERENCES watchlist_items (id) ON DELETE CASCADE,
  check_kind   TEXT NOT NULL CHECK (check_kind IN ('dns', 'certificates', 'kev')),
  next_at      TEXT NOT NULL,
  tried_at     TEXT,
  problem      TEXT,
  state_json   TEXT CHECK (json_valid(state_json)),
  source_url   TEXT,
  retrieved_at TEXT,
  PRIMARY KEY (item_id, check_kind),
  CHECK ((state_json IS NULL) = (retrieved_at IS NULL) AND (state_json IS NULL) = (source_url IS NULL))
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_watchlist_checks_next ON watchlist_checks (next_at);
CREATE INDEX idx_watchlist_checks_kind ON watchlist_checks (check_kind);

CREATE TABLE watchlist_changes (
  id          TEXT PRIMARY KEY,
  item_id     TEXT NOT NULL REFERENCES watchlist_items (id) ON DELETE CASCADE,
  check_kind  TEXT NOT NULL CHECK (check_kind IN ('dns', 'certificates', 'kev')),
  before_json TEXT NOT NULL CHECK (json_valid(before_json)),
  after_json  TEXT NOT NULL CHECK (json_valid(after_json)),
  raw_json    TEXT NOT NULL CHECK (json_valid(raw_json)),
  source_url  TEXT NOT NULL,
  before_at   TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  seen_at     TEXT
) STRICT;

CREATE INDEX idx_watchlist_changes_item ON watchlist_changes (item_id, detected_at DESC);
CREATE INDEX idx_watchlist_changes_detected ON watchlist_changes (detected_at);

-- Prices, countries and places. Nothing checks these: they are links to pages of Darshan.
CREATE TABLE watchlist_links (
  owner_id   INTEGER NOT NULL CHECK (owner_id > 0),
  link       TEXT NOT NULL CHECK (link LIKE '/%' AND length(link) <= 2100),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, link)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER trg_watchlist_links_limit
BEFORE INSERT ON watchlist_links
WHEN (SELECT count(*) FROM watchlist_links WHERE owner_id = NEW.owner_id) >= 60
BEGIN
  SELECT RAISE(ABORT, 'watchlist is limited to 60 pages');
END;
