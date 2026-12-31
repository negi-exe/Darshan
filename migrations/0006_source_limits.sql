-- When a limit next allows a request, shared by every Worker instance.
-- limit_key is "host:<hostname>" after a 429, so one registry's limit does not stop the
-- others, or "source:<id>" for a source with a minimum gap between requests.
CREATE TABLE source_limits (
  limit_key       TEXT PRIMARY KEY,
  next_allowed_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_source_limits_next ON source_limits (next_allowed_at);

-- Replaced by the table above. Nothing has ever written to this column.
ALTER TABLE source_health DROP COLUMN next_allowed_at;
