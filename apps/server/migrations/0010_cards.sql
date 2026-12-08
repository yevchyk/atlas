-- Player cards and squads (issue B8).
ALTER TABLE players
  ADD COLUMN level integer NOT NULL DEFAULT 1,
  ADD COLUMN xp integer NOT NULL DEFAULT 0,
  ADD COLUMN starter_granted boolean NOT NULL DEFAULT false;

CREATE TABLE player_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  creature_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('permanent', 'temporary')),
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  -- Temporary cards only: creatures left. Permanent stacks follow the level.
  count integer CHECK (count IS NULL OR count >= 0),
  -- The battle this card is fighting in; one battle at a time.
  battle_id uuid,
  -- Temporary cards whose last creature died. Kept for history, never shown as usable.
  lost_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'temporary') = (count IS NOT NULL))
);

CREATE INDEX player_cards_player ON player_cards (player_id) WHERE lost_at IS NULL;

-- The squad a player takes into battle: card positions in the two rows.
CREATE TABLE player_squads (
  player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  slots jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
