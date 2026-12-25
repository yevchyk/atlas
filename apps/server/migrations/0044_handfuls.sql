-- Handfuls a walker has taken in the current period from mills and fairs on the way.
-- `marks` are not places: each fits thousands of them, so the row does not tell where the player has been.
CREATE TABLE player_handfuls (
  player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  period integer NOT NULL,
  marks smallint[] NOT NULL DEFAULT '{}'
);
