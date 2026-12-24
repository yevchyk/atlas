-- Old things a player has found in chests (content/world/finds.json): which and how many.
-- No places and no times: it tells nothing about where the player walks.
CREATE TABLE player_finds (
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  find text NOT NULL,
  count integer NOT NULL DEFAULT 1 CHECK (count > 0),
  PRIMARY KEY (player_id, find)
);
