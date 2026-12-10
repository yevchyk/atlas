-- What each battle paid (issue B11). One row per battle: the primary key makes the payout happen once.
CREATE TABLE battle_rewards (
  battle_id uuid PRIMARY KEY REFERENCES battles (id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  reward jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
