CREATE TABLE sessions (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  deck_json TEXT NOT NULL CHECK (
    json_valid(deck_json) AND json_type(deck_json) = 'array' AND json_array_length(deck_json) = 100
  ),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) STRICT;

CREATE INDEX sessions_expiration ON sessions (expires_at);

CREATE TABLE leaderboard_entries (
  id INTEGER PRIMARY KEY,
  -- Intentionally no foreign key: removing an expired private deck must not
  -- remove its public result. The capability and digest are never selected publicly.
  session_id TEXT NOT NULL UNIQUE CHECK (length(session_id) = 36),
  submission_hash TEXT NOT NULL CHECK (
    length(submission_hash) = 64 AND submission_hash NOT GLOB '*[^0-9a-f]*'
  ),
  nickname TEXT NOT NULL CHECK (length(nickname) BETWEEN 1 AND 20),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND answered),
  answered INTEGER NOT NULL CHECK (answered BETWEEN 20 AND 100),
  accuracy REAL NOT NULL CHECK (
    accuracy BETWEEN 0 AND 1 AND abs(accuracy - (score * 1.0 / answered)) < 0.000000000001
  ),
  acc_drug INTEGER CHECK (acc_drug BETWEEN 0 AND 100),
  acc_pokemon INTEGER CHECK (acc_pokemon BETWEEN 0 AND 100),
  max_streak INTEGER NOT NULL CHECK (max_streak BETWEEN 0 AND score),
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX leaderboard_ranking
  ON leaderboard_entries (score DESC, answered DESC, accuracy DESC, created_at ASC);
