-- Squads with a name of their own (content/battle/veterans.json). Their fighters are not counted in
-- army_players.army; a band that has fallen stays here only to be remembered.
CREATE TABLE army_bands (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  troop text NOT NULL,
  name text NOT NULL,
  fighters integer NOT NULL CHECK (fighters >= 0),
  battles integer NOT NULL DEFAULT 0,
  wins integer NOT NULL DEFAULT 0,
  kills integer NOT NULL DEFAULT 0,
  scars integer NOT NULL DEFAULT 0,
  traits jsonb NOT NULL DEFAULT '[]',
  -- The battle it is at now. Like the leader's one, it is set just before the battle itself is written down.
  battle_id uuid,
  fallen_at timestamptz,
  fallen_where text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX army_bands_player ON army_bands (player_id) WHERE fallen_at IS NULL;
