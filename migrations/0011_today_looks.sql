-- What the owner had seen when they last caught up on the Today page, to compare with now.
-- One small row each: prices and the version of each of Wikipedia's war maps. No searches.
CREATE TABLE today_looks (
  owner_id   INTEGER PRIMARY KEY CHECK (owner_id > 0),
  looked_at  TEXT NOT NULL,
  state_json TEXT NOT NULL CHECK (json_valid(state_json) AND length(state_json) <= 16384)
) STRICT;
