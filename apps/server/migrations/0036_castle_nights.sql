-- What happened at a castle at night: the horde, whether the walls held, and what it brought.
-- To take the night horde out of the game: content/battle/night.json, `enabled`: false. The table may stay.
CREATE TABLE castle_nights (
  castle_id uuid NOT NULL REFERENCES castles (id) ON DELETE CASCADE,
  -- The date of the morning after.
  night date NOT NULL,
  horde text NOT NULL,
  -- Steps of strength of the horde, and nights held in a row, this one included (0 after a defeat).
  wave integer NOT NULL,
  held integer NOT NULL,
  -- {worth, own, foe, broken, loot, joined, advice}: numbers for the morning.
  result jsonb NOT NULL,
  -- With the seed it is enough to show the whole night again. Kept for the latest night only.
  scenario jsonb,
  place_id uuid REFERENCES field_places (id),
  seed bigint NOT NULL,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (castle_id, night)
);
