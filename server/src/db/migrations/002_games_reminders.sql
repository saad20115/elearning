-- Kid games the parent can switch on or off, and beginner graduation.
ALTER TABLE profiles
  ADD COLUMN games text[] NOT NULL DEFAULT '{choose_picture,repeat_after_me,say_picture,talk_friend}',
  ADD COLUMN no_hint_streak int NOT NULL DEFAULT 0,
  -- Reminder settings (section 9 of the plan); NULL = defaults.
  ADD COLUMN reminders jsonb;

-- 'local' = Ollama on the server, 'claude' = Claude Haiku (needs ANTHROPIC_API_KEY).
ALTER TABLE family_settings
  ADD COLUMN llm_provider text NOT NULL DEFAULT 'local' CHECK (llm_provider IN ('local', 'claude'));

-- One row per reminder sent, so the 5-minute check never sends twice.
CREATE TABLE sent_reminders (
  profile_id int NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind       text NOT NULL,
  key        text NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, kind, key)
);
