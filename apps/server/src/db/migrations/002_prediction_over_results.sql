CREATE TABLE IF NOT EXISTS prediction_over_results (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings INTEGER NOT NULL CHECK (innings >= 1),
  over INTEGER NOT NULL CHECK (over >= 1),
  total_runs INTEGER NOT NULL CHECK (total_runs >= 0),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  scored_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_id, innings, over)
);
