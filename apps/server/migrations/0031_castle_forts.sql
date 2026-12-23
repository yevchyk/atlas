-- A fort the player has drawn around the keep of their castle, on the field cut at the castle's public point.
CREATE TABLE castle_forts (
  castle_id uuid PRIMARY KEY REFERENCES castles (id) ON DELETE CASCADE,
  -- The field it is drawn on. When the castle moves, the fort is packed up and paid back.
  place_id uuid NOT NULL REFERENCES field_places (id),
  -- [{kind, x, y, dir?, broken?}] on the grid of content/battle/fort.json.
  pieces jsonb NOT NULL DEFAULT '[]',
  -- [{troop, count}]: who defends the castle if they are at home when it is attacked.
  garrison jsonb NOT NULL DEFAULT '[]',
  doctrine text NOT NULL DEFAULT 'defensive',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The owner of the besieged castle, and their fighters who defend it.
ALTER TABLE field_battles
  ADD COLUMN owner_id uuid REFERENCES players (id) ON DELETE CASCADE,
  ADD COLUMN owner_sent jsonb,
  ADD COLUMN owner_result jsonb;
CREATE INDEX field_battles_owner ON field_battles (owner_id) WHERE owner_id IS NOT NULL;

-- A won siege is written down for battles of both kinds now.
ALTER TABLE siege_results DROP CONSTRAINT siege_results_battle_id_fkey;
