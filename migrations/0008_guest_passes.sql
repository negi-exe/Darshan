-- Guest passes: a way in for people the owner chooses, without GitHub.

-- code_hash is the SHA-256 of a random code, so a copy of the database cannot be used to sign in.
CREATE TABLE guest_passes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 2 AND 30 AND name = lower(name)),
  code_hash       TEXT NOT NULL CHECK (length(code_hash) = 64),
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL CHECK (expires_at > created_at),
  last_sign_in_at TEXT
) STRICT;

CREATE INDEX idx_guest_passes_expires ON guest_passes (expires_at);

CREATE TRIGGER trg_guest_passes_limit
BEFORE INSERT ON guest_passes
WHEN (SELECT count(*) FROM guest_passes) >= 10
BEGIN
  SELECT RAISE(ABORT, 'guest passes are limited to 10');
END;

-- Kept apart from the owner's sessions, so a mistake here cannot make a guest the owner.
-- Ending a pass deletes its sessions.
CREATE TABLE guest_sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  pass_id    INTEGER NOT NULL REFERENCES guest_passes (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL CHECK (expires_at > created_at)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_guest_sessions_pass ON guest_sessions (pass_id);
CREATE INDEX idx_guest_sessions_expires ON guest_sessions (expires_at);
