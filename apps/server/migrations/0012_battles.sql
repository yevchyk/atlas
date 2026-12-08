-- Battles on the server (issue B10). The server owns the truth: the full engine state lives here,
-- clients send intents (moves) and replay from the state's record.
CREATE TABLE battles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('lair', 'monster', 'siege')),
  -- What the player fights: a world object id for lairs.
  target_id text NOT NULL,
  -- The player's default strategy: it moves for them when they let the clock run out.
  strategy text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
  state jsonb NOT NULL,
  -- When the current player move is due; null when the battle is over.
  turn_deadline timestamptz,
  winner text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX battles_player_active ON battles (player_id) WHERE status = 'active';
CREATE INDEX battles_deadline ON battles (turn_deadline) WHERE status = 'active';
