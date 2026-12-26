-- Houses of fighters that have no place in the castle lie in the archive: since when. Null: the house stands.
ALTER TABLE army_dwellings ADD COLUMN archived_at timestamptz;

-- Real places of Ukraine that have given their house already, in the order of the alphabet: only that they have, never
-- when.
ALTER TABLE army_players ADD COLUMN wonders text[] NOT NULL DEFAULT '{}';
