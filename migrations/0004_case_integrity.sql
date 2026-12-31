-- Closes two gaps in 0001_cases.

-- INSERT OR REPLACE deletes the old row and adds a new one, so it never fires the
-- UPDATE trigger that keeps findings fixed.
CREATE TRIGGER trg_case_findings_no_replace
BEFORE INSERT ON case_findings
WHEN EXISTS (SELECT 1 FROM case_findings WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'case findings are fixed snapshots');
END;

-- A note may only point at a finding in its own case. Otherwise a note could
-- reach into a case that belongs to someone else.
CREATE TRIGGER trg_case_notes_same_case_insert
BEFORE INSERT ON case_notes
WHEN NEW.finding_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM case_findings WHERE id = NEW.finding_id AND case_id = NEW.case_id)
BEGIN
  SELECT RAISE(ABORT, 'a note and its finding must be in the same case');
END;

CREATE TRIGGER trg_case_notes_same_case_update
BEFORE UPDATE OF case_id, finding_id ON case_notes
WHEN NEW.finding_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM case_findings WHERE id = NEW.finding_id AND case_id = NEW.case_id)
BEGIN
  SELECT RAISE(ABORT, 'a note and its finding must be in the same case');
END;
