-- Cases and everything saved in them.
-- Times are ISO 8601 UTC text. Ids are UUIDs made by the Worker.
-- Child rows carry no owner: every query must join to cases and filter on owner_email.

CREATE TABLE cases (
  id          TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL CHECK (owner_email = lower(owner_email) AND owner_email LIKE '%_@_%'),
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) STRICT;

CREATE INDEX idx_cases_owner_updated ON cases (owner_email, updated_at DESC);

-- A finding is a fixed snapshot of what a source said at one moment.
CREATE TABLE case_findings (
  id                 TEXT PRIMARY KEY,
  case_id            TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  indicator_type     TEXT NOT NULL CHECK (indicator_type IN ('domain', 'ip', 'asn', 'url', 'hash', 'cve', 'org')),
  indicator_value    TEXT NOT NULL,
  title              TEXT NOT NULL,
  source_id          TEXT NOT NULL,
  source_name        TEXT NOT NULL,
  source_url         TEXT NOT NULL,
  retrieved_at       TEXT NOT NULL,
  raw_json           TEXT NOT NULL CHECK (json_valid(raw_json)),
  saved_at           TEXT NOT NULL,
  -- Admiralty scale. Blank until the analyst sets it; rated_at records when.
  source_reliability TEXT CHECK (source_reliability IN ('A', 'B', 'C', 'D', 'E', 'F')),
  info_credibility   INTEGER CHECK (info_credibility BETWEEN 1 AND 6),
  rated_at           TEXT,
  CHECK ((source_reliability IS NULL AND info_credibility IS NULL) = (rated_at IS NULL))
) STRICT;

CREATE INDEX idx_case_findings_case ON case_findings (case_id, saved_at);
CREATE INDEX idx_case_findings_indicator ON case_findings (indicator_type, indicator_value);

-- Ratings may change. The evidence may not.
CREATE TRIGGER trg_case_findings_immutable
BEFORE UPDATE OF id, case_id, indicator_type, indicator_value, title, source_id, source_name,
  source_url, retrieved_at, raw_json, saved_at ON case_findings
BEGIN
  SELECT RAISE(ABORT, 'case findings are fixed snapshots');
END;

-- What each source returned when the analyst saved, including failures,
-- so a report can say which sources did not answer.
CREATE TABLE case_source_runs (
  id              TEXT PRIMARY KEY,
  case_id         TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  indicator_type  TEXT NOT NULL CHECK (indicator_type IN ('domain', 'ip', 'asn', 'url', 'hash', 'cve', 'org')),
  indicator_value TEXT NOT NULL,
  source_id       TEXT NOT NULL,
  source_name     TEXT NOT NULL,
  source_url      TEXT,
  status          TEXT NOT NULL CHECK (status IN ('ok', 'empty', 'rate_limited', 'unavailable', 'not_configured')),
  message         TEXT,
  attempted_at    TEXT NOT NULL
) STRICT;

CREATE INDEX idx_case_source_runs_case ON case_source_runs (case_id, attempted_at);

CREATE TABLE case_notes (
  id         TEXT PRIMARY KEY,
  case_id    TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  finding_id TEXT REFERENCES case_findings (id) ON DELETE SET NULL,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_case_notes_case ON case_notes (case_id, created_at);
CREATE INDEX idx_case_notes_finding ON case_notes (finding_id);

CREATE TABLE case_tags (
  case_id TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  tag     TEXT NOT NULL CHECK (length(tag) BETWEEN 1 AND 50),
  PRIMARY KEY (case_id, tag)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_case_tags_tag ON case_tags (tag);

CREATE TABLE case_events (
  id          INTEGER PRIMARY KEY,
  case_id     TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json)),
  created_at  TEXT NOT NULL
) STRICT;

CREATE INDEX idx_case_events_case ON case_events (case_id, created_at);
