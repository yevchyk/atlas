-- Feedback and bug reports from the closed alpha (issue U3).
CREATE TABLE feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bug', 'idea', 'other')),
  text text NOT NULL,
  page text,
  user_agent text,
  screen text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX feedback_player_time ON feedback (player_id, created_at);
CREATE INDEX feedback_time ON feedback (created_at DESC);
