-- Fighters of the big battles. (0025 is the role migration; 0026–0034 belong to player content.)
CREATE TABLE army_players (
  player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  nation text NOT NULL,
  -- Fighters at home, by troop id. Those at a battle are written down in that battle.
  army jsonb NOT NULL DEFAULT '{}',
  -- Hidden buildings whose cards the player has found.
  cards jsonb NOT NULL DEFAULT '[]',
  -- The last meeting on the map: only the latest cell, never a list of places (privacy).
  wild_cell text,
  wild_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Faction buildings that send fighters little by little. Nothing ticks: `since` says from when, by troop id.
CREATE TABLE army_dwellings (
  player_id uuid NOT NULL REFERENCES army_players (player_id) ON DELETE CASCADE,
  dwelling text NOT NULL,
  level integer NOT NULL CHECK (level >= 1),
  since jsonb NOT NULL,
  PRIMARY KEY (player_id, dwelling)
);

-- Fighters made in the forge by admins. A retired one cannot be got any more, but those who have it keep it.
CREATE TABLE forged_fighters (
  id text PRIMARY KEY,
  fighter jsonb NOT NULL,
  retired boolean NOT NULL DEFAULT false,
  made_by uuid REFERENCES players (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
