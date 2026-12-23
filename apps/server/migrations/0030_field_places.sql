-- Battle fields cut from the real map around a place (a lair, a castle). One place, one field: it is cut
-- once and kept. `map` is null where no battle can be fought.
CREATE TABLE field_places (
  id uuid PRIMARY KEY,
  key text NOT NULL UNIQUE,
  map jsonb,
  -- Where the place itself is on the field, centimetres: {x, y}.
  spot jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE field_battles
  ADD COLUMN kind text NOT NULL DEFAULT 'scenario' CHECK (kind IN ('scenario', 'lair', 'siege')),
  -- The lair or the castle.
  ADD COLUMN target text,
  ADD COLUMN place_id uuid REFERENCES field_places (id),
  -- Who fights whom, when it is not a scenario from the content.
  ADD COLUMN plan jsonb,
  -- Who leads the player's side: 'captain' or the id of a hero card.
  ADD COLUMN leader text;
CREATE INDEX field_battles_target ON field_battles (target) WHERE status = 'active';

-- The captain comes with the nation. Heroes from cards lead more battles at once.
ALTER TABLE army_players
  ADD COLUMN captain_xp integer NOT NULL DEFAULT 0 CHECK (captain_xp >= 0),
  ADD COLUMN captain_battle uuid,
  ADD COLUMN captain_out_until timestamptz;
