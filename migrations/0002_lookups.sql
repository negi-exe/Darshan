-- Lookup cache, source health and per-user rate limits.

-- fresh_until: serve without asking the source again.
-- delete_after: until then, an expired row may still be served, labelled with its age,
-- when the source fails. The daily clean-up deletes by delete_after.
CREATE TABLE lookup_cache (
  source_id       TEXT NOT NULL,
  indicator_type  TEXT NOT NULL CHECK (indicator_type IN ('domain', 'ip', 'asn', 'url', 'hash', 'cve', 'org')),
  indicator_value TEXT NOT NULL,
  -- Failures are never cached as results.
  status          TEXT NOT NULL CHECK (status IN ('ok', 'empty')),
  result_json     TEXT NOT NULL CHECK (json_valid(result_json)),
  source_url      TEXT NOT NULL,
  retrieved_at    TEXT NOT NULL,
  fresh_until     TEXT NOT NULL,
  delete_after    TEXT NOT NULL CHECK (delete_after >= fresh_until),
  PRIMARY KEY (source_id, indicator_type, indicator_value)
) STRICT;

CREATE INDEX idx_lookup_cache_delete_after ON lookup_cache (delete_after);

-- Latest state of each source, shared by all requests so limits hold across Worker instances.
CREATE TABLE source_health (
  source_id       TEXT PRIMARY KEY,
  last_status     TEXT NOT NULL CHECK (last_status IN ('ok', 'empty', 'rate_limited', 'unavailable')),
  last_message    TEXT,
  last_success_at TEXT,
  last_failure_at TEXT,
  next_allowed_at TEXT,
  updated_at      TEXT NOT NULL
) STRICT, WITHOUT ROWID;

-- One row per source per UTC day, for error rate and quota used.
CREATE TABLE source_usage (
  source_id    TEXT NOT NULL,
  day          TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  requests     INTEGER NOT NULL DEFAULT 0,
  successes    INTEGER NOT NULL DEFAULT 0,
  rate_limited INTEGER NOT NULL DEFAULT 0,
  failures     INTEGER NOT NULL DEFAULT 0,
  total_ms     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source_id, day)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_source_usage_day ON source_usage (day);

-- window_start is Unix seconds, rounded down to the window length.
CREATE TABLE user_rate_limits (
  user_email    TEXT NOT NULL,
  window_start  INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_email, window_start)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_user_rate_limits_window ON user_rate_limits (window_start);
