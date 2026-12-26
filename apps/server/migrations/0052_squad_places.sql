-- Places for squads, as in Heroes V: every hero and the castle have so many, and a building of its own, «Казарма»,
-- gives them. Nobody loses a fighter: whoever has more than fits finds the rest at the gate.
INSERT INTO castle_buildings (castle_id, building, level)
SELECT c.id, 'barracks',
  GREATEST(1, LEAST(3, COALESCE(
    (SELECT level FROM castle_buildings h WHERE h.castle_id = c.id AND h.building = 'town-hall'), 1)))
FROM castles c
ON CONFLICT DO NOTHING;

-- Who stands where: {"captain": {"here": [{"troop", "count", "band"}], "away": {"battle", "squads"}}, "castle": …}.
-- The fighters themselves are counted in `army` and `army_bands` as before; this says only where they stand.
ALTER TABLE army_players ADD COLUMN slots jsonb NOT NULL DEFAULT '{}';

-- The garrison that the owner has chosen stands in the places of the castle now. Everybody else finds a place when the
-- army is next looked at. castle_forts.garrison is not read any more; it stays until the places have proved good.
UPDATE army_players p SET slots = jsonb_build_object('castle', jsonb_build_object('here', f.garrison))
FROM castles c JOIN castle_forts f ON f.castle_id = c.id
WHERE c.owner_id = p.player_id AND jsonb_array_length(f.garrison) > 0;
