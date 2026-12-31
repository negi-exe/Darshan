-- Alerts the owner sets, what set them off, and the headline archive.

-- subject: a market symbol, "lat,lon", words, or empty for earthquakes. label is what the owner sees.
-- met: whether a price is past its line now, so that it alerts once per crossing.
CREATE TABLE alert_rules (
  id            TEXT PRIMARY KEY,
  owner_id      INTEGER NOT NULL CHECK (owner_id > 0),
  kind          TEXT NOT NULL CHECK (kind IN ('price', 'weather', 'quake', 'headline')),
  subject       TEXT NOT NULL CHECK (length(subject) <= 100),
  label         TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  measure       TEXT NOT NULL CHECK (measure IN ('above', 'below', 'hottest', 'coldest', 'rain', 'wind', 'magnitude', 'words')),
  threshold     REAL NOT NULL,
  met           INTEGER NOT NULL DEFAULT 0 CHECK (met IN (0, 1)),
  created_at    TEXT NOT NULL,
  checked_at    TEXT,
  checked_value TEXT,
  problem       TEXT,
  UNIQUE (owner_id, kind, subject, measure, threshold)
) STRICT;

CREATE INDEX idx_alert_rules_kind ON alert_rules (kind);

CREATE TRIGGER trg_alert_rules_limit
BEFORE INSERT ON alert_rules
WHEN (SELECT count(*) FROM alert_rules WHERE owner_id = NEW.owner_id) >= 25
BEGIN
  SELECT RAISE(ABORT, 'alerts are limited to 25');
END;

-- event_key stops one event from alerting twice.
CREATE TABLE alert_hits (
  id           TEXT PRIMARY KEY,
  rule_id      TEXT NOT NULL REFERENCES alert_rules (id) ON DELETE CASCADE,
  event_key    TEXT NOT NULL,
  title        TEXT NOT NULL,
  link         TEXT,
  source_name  TEXT NOT NULL,
  source_url   TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  raw_json     TEXT NOT NULL CHECK (json_valid(raw_json)),
  seen_at      TEXT,
  UNIQUE (rule_id, event_key)
) STRICT;

CREATE INDEX idx_alert_hits_retrieved ON alert_hits (retrieved_at);

-- One row per quarter-hour of GDELT's list, holding only what passed the word filter.
-- One row, not one per headline, keeps writes and reads far below the free limits.
CREATE TABLE headline_slices (
  owner_id     INTEGER NOT NULL CHECK (owner_id > 0),
  slice        TEXT NOT NULL CHECK (length(slice) = 14),
  item_count   INTEGER NOT NULL,
  items_json   TEXT NOT NULL CHECK (json_valid(items_json)),
  source_url   TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, slice)
) STRICT;

CREATE INDEX idx_headline_slices_slice ON headline_slices (slice);
