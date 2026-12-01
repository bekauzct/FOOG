-- QuizPro initial schema
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'teacher' CHECK (role IN ('teacher', 'player', 'admin')),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quizzes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language    TEXT NOT NULL DEFAULT 'uz' CHECK (language IN ('uz', 'ru', 'en')),
  difficulty  TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai_topic', 'ai_document')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quizzes_owner_idx ON quizzes(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS questions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id       UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position      INT NOT NULL,
  text          TEXT NOT NULL,
  options       JSONB NOT NULL,
  correct_index INT NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation   TEXT NOT NULL DEFAULT '',
  time_limit    INT NOT NULL DEFAULT 20 CHECK (time_limit BETWEEN 5 AND 240),
  points        INT NOT NULL DEFAULT 1000 CHECK (points IN (0, 500, 1000, 2000))
);
CREATE INDEX IF NOT EXISTS questions_quiz_idx ON questions(quiz_id, position);

CREATE TABLE IF NOT EXISTS game_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id       UUID REFERENCES quizzes(id) ON DELETE SET NULL,
  host_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pin           CHAR(6) NOT NULL,
  mode          TEXT NOT NULL DEFAULT 'classic' CHECK (mode IN ('classic', 'accuracy', 'blitz')),
  status        TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'running', 'finished', 'aborted')),
  quiz_title    TEXT NOT NULL,
  quiz_snapshot JSONB NOT NULL,
  started_at    TIMESTAMPTZ,
  ended_at      TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_host_idx ON game_sessions(host_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_active_pin_idx ON game_sessions(pin) WHERE status IN ('lobby', 'running');

CREATE TABLE IF NOT EXISTS players (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  nickname      TEXT NOT NULL,
  score         INT NOT NULL DEFAULT 0,
  correct_count INT NOT NULL DEFAULT 0,
  final_rank    INT,
  kicked        BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS players_session_nick_idx ON players(session_id, lower(nickname));
CREATE INDEX IF NOT EXISTS players_user_idx ON players(user_id);

CREATE TABLE IF NOT EXISTS answers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  player_id      UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  question_index INT NOT NULL,
  selected_index INT NOT NULL CHECK (selected_index BETWEEN 0 AND 3),
  is_correct     BOOLEAN NOT NULL,
  response_ms    INT NOT NULL,
  points         INT NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_id, question_index)
);
CREATE INDEX IF NOT EXISTS answers_session_idx ON answers(session_id, question_index);
