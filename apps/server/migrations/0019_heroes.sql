-- Heroes (issue H1). A hero is a permanent card that left the squad; it keeps the card's row.
CREATE TABLE heroes (
  card_id uuid PRIMARY KEY REFERENCES player_cards (id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  promoted_at timestamptz NOT NULL,
  -- The battle this hero leads; one at a time.
  battle_id uuid
);
CREATE INDEX heroes_player ON heroes (player_id);

-- Nomad mode: without a castle, heroes change at most once per pause.
ALTER TABLE players ADD COLUMN hero_changed_at timestamptz;

-- The hero who leads a battle (none for a player without heroes).
ALTER TABLE battles ADD COLUMN hero_id uuid;
