CREATE TABLE tournaments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  held_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'active', 'finished')),
  start_min INTEGER NOT NULL DEFAULT 540,
  end_min INTEGER NOT NULL DEFAULT 720,
  courts INTEGER NOT NULL DEFAULT 2,
  match_minutes INTEGER NOT NULL DEFAULT 10,
  interval_minutes INTEGER NOT NULL DEFAULT 3,
  champion TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_tournaments_held_on ON tournaments (held_on);

-- 大会に参加するチーム。名前は大会ごとに持つ（部署名の変更・合併・分割に対応するため）
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  withdrawn INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tournament_id, name)
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (entry_id, name)
);

CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
  court INTEGER NOT NULL,
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  home_entry_id TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  away_entry_id TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  finished INTEGER NOT NULL DEFAULT 0,
  CHECK (home_entry_id <> away_entry_id)
);
CREATE INDEX idx_matches_tournament ON matches (tournament_id, start_min);
CREATE INDEX idx_matches_home ON matches (home_entry_id);
CREATE INDEX idx_matches_away ON matches (away_entry_id);

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  member_id TEXT REFERENCES members (id) ON DELETE CASCADE,
  own_goal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
  CHECK (own_goal = 0 OR member_id IS NULL)
);
CREATE INDEX idx_goals_match ON goals (match_id);
CREATE INDEX idx_goals_entry ON goals (entry_id);
CREATE INDEX idx_goals_member ON goals (member_id);

-- 管理者セッション。トークン本体ではなく HMAC だけを保存する
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- パスワード総当たり対策
CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY,
  ip TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_ip ON login_attempts (ip, attempted_at);
