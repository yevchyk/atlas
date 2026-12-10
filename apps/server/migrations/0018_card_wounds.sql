-- Wounded creatures of permanent cards (issue C5). Lazy healing: `wounded` as of `wounded_at`;
-- what has healed since is computed from the healing rate when someone looks.
ALTER TABLE player_cards ADD COLUMN wounded integer NOT NULL DEFAULT 0 CHECK (wounded >= 0);
ALTER TABLE player_cards ADD COLUMN wounded_at timestamptz;
