CREATE TABLE family_settings (
  id              int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  parent_pin_hash text
);
INSERT INTO family_settings (id) VALUES (1);

CREATE TABLE profiles (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  track         text NOT NULL CHECK (track IN ('kid', 'beginner', 'free')),
  avatar        text NOT NULL DEFAULT 'boy',
  level         text NOT NULL DEFAULT 'A1',
  age           int,
  daily_minutes int NOT NULL DEFAULT 10,
  allowed_from  int NOT NULL DEFAULT 0 CHECK (allowed_from BETWEEN 0 AND 24),
  allowed_to    int NOT NULL DEFAULT 24 CHECK (allowed_to BETWEEN 0 AND 24),
  topics        text[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sentences (
  id         serial PRIMARY KEY,
  profile_id int NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  en         text NOT NULL,
  ar         text NOT NULL DEFAULT '',
  mistake    text NOT NULL DEFAULT '',
  topic      text NOT NULL DEFAULT '',
  source     text NOT NULL CHECK (source IN ('conversation', 'import', 'hint')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sentences_profile_en ON sentences (profile_id, lower(btrim(en)));

CREATE TABLE reviews (
  sentence_id    int PRIMARY KEY REFERENCES sentences(id) ON DELETE CASCADE,
  box            int NOT NULL DEFAULT 1 CHECK (box BETWEEN 1 AND 5),
  due_at         timestamptz,
  queued         boolean NOT NULL DEFAULT false,
  mistakes_count int NOT NULL DEFAULT 0,
  max_hint_used  int NOT NULL DEFAULT 0,
  mastered_at    timestamptz
);
CREATE INDEX reviews_due ON reviews (due_at) WHERE NOT queued;

CREATE TABLE sessions (
  id                  serial PRIMARY KEY,
  profile_id          int NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  started_at          timestamptz NOT NULL,
  last_activity_at    timestamptz NOT NULL,
  ended_at            timestamptz,
  turns               int NOT NULL DEFAULT 0,
  correct_turns       int NOT NULL DEFAULT 0,
  new_sentences       int NOT NULL DEFAULT 0,
  arabic_bridge_count int NOT NULL DEFAULT 0,
  due_sentence_ids    int[] NOT NULL DEFAULT '{}'
);
CREATE INDEX sessions_profile_started ON sessions (profile_id, started_at);

CREATE TABLE messages (
  id         bigserial PRIMARY KEY,
  session_id int NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_session ON messages (session_id, id);

CREATE TABLE attempts (
  id            bigserial PRIMARY KEY,
  profile_id    int NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  sentence_id   int REFERENCES sentences(id) ON DELETE SET NULL,
  expected      text NOT NULL,
  spoken_text   text NOT NULL,
  match_percent int NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  token      text PRIMARY KEY,
  platform   text NOT NULL,
  profile_id int REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
