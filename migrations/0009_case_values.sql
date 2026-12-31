-- What a finding said, as the analyst saw it. 0001_cases kept only its title and raw data.
ALTER TABLE case_findings ADD COLUMN value TEXT NOT NULL DEFAULT '';

DROP TRIGGER trg_case_findings_immutable;
CREATE TRIGGER trg_case_findings_immutable
BEFORE UPDATE OF id, case_id, indicator_type, indicator_value, title, value, source_id, source_name,
  source_url, retrieved_at, raw_json, saved_at ON case_findings
BEGIN
  SELECT RAISE(ABORT, 'case findings are fixed snapshots');
END;

-- Saving the same thing twice changes nothing.
CREATE UNIQUE INDEX idx_case_findings_once
  ON case_findings (case_id, source_id, indicator_type, indicator_value, title, value, retrieved_at);
CREATE UNIQUE INDEX idx_case_source_runs_once
  ON case_source_runs (case_id, source_id, indicator_type, indicator_value, attempted_at);
