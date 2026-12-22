-- Krikbuzz Live — Initial PostgreSQL Schema (Step 1)
-- Numbering convention: 1-based for innings, over_number, and ball_number.
-- Critical invariant: seq is monotonically increasing per match; wides/no-balls increment seq
-- but do NOT increment legal_balls.

-- 1. Users & Authorization
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

-- 2. Matches & Metadata
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'completed')),
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  current_innings INTEGER NOT NULL DEFAULT 1 CHECK (current_innings >= 1),
  last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Innings
CREATE TABLE IF NOT EXISTS innings (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings_number INTEGER NOT NULL CHECK (innings_number >= 1),
  batting_team TEXT NOT NULL,
  bowling_team TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'live', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, innings_number)
);

-- 4. Players
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  team_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team_id ON players (team_id);

-- 5. Current Scoreboard Projection (locked row for atomic seq allocation & over-start locking)
CREATE TABLE IF NOT EXISTS match_state (
  match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  innings_number INTEGER NOT NULL DEFAULT 1 CHECK (innings_number >= 1),
  runs INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
  wickets INTEGER NOT NULL DEFAULT 0 CHECK (wickets >= 0 AND wickets <= 10),
  legal_balls INTEGER NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
  current_over INTEGER NOT NULL DEFAULT 1 CHECK (current_over >= 1),
  total_overs INTEGER NOT NULL DEFAULT 20 CHECK (total_overs >= 1),
  striker_id TEXT REFERENCES players(id),
  non_striker_id TEXT REFERENCES players(id),
  bowler_id TEXT REFERENCES players(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Immutable Delivery History
CREATE TABLE IF NOT EXISTS balls (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  innings_id TEXT NOT NULL REFERENCES innings(id) ON DELETE CASCADE,
  innings_number INTEGER NOT NULL CHECK (innings_number >= 1),
  over_number INTEGER NOT NULL CHECK (over_number >= 1),
  ball_number INTEGER NOT NULL CHECK (ball_number >= 1),
  batter TEXT NOT NULL,
  bowler TEXT NOT NULL,
  batter_id TEXT REFERENCES players(id),
  bowler_id TEXT REFERENCES players(id),
  batter_runs INTEGER NOT NULL DEFAULT 0 CHECK (batter_runs >= 0),
  extras INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
  total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  wicket BOOLEAN NOT NULL DEFAULT FALSE,
  dismissal_type TEXT,
  legal BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Unique delivery sequence within a match
  UNIQUE (match_id, seq)
);

-- Replay queries: WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC
CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
-- Over aggregation queries for predictions & Ask the match
CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over ON balls (match_id, innings_number, over_number);

-- 7. Fan Predictions & Scoring
CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings INTEGER NOT NULL CHECK (innings >= 1),
  over INTEGER NOT NULL CHECK (over >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points INTEGER CHECK (points IN (0, 3, 10)),
  status TEXT NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'scored')),
  scored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One prediction per user, match, innings and over
  UNIQUE (user_id, match_id, innings, over)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_innings_over ON predictions (match_id, innings, over);
CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id);

-- 8. Persistent Fan Chat History
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Stable cursor pagination index
CREATE INDEX IF NOT EXISTS idx_chat_messages_match_created ON chat_messages (match_id, created_at DESC, id DESC);

-- 9. AI Commentary (linked to a ball; deferred AI worker)
CREATE TABLE IF NOT EXISTS commentaries (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  ball_seq INTEGER NOT NULL,
  text TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One commentary record per ball
  UNIQUE (match_id, ball_seq)
);

-- 10. Transactional Outbox for Reliable Event Publication
CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INTEGER,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox_events (id) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_outbox_match_seq ON outbox_events (match_id, seq);
