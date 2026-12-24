-- A lair put close to somebody who has not beaten one yet. Only that player sees it, so it tells nobody else
-- that a newcomer lives around; everything the world itself has drawn belongs to nobody.
ALTER TABLE world_objects ADD COLUMN player_id uuid REFERENCES players (id) ON DELETE CASCADE;
CREATE INDEX world_objects_player ON world_objects (player_id) WHERE player_id IS NOT NULL;
