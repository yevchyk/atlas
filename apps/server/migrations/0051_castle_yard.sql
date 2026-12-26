-- The yard of a castle comes from a building of its own now, «Мулярня», and no longer from the town hall. Nobody loses
-- what they could build yesterday: its level is that of the town hall. Whoever has built wider than its first yard
-- (80 metres of the old 120), or more than fits there, gets the third level.
INSERT INTO castle_buildings (castle_id, building, level)
SELECT c.id, 'masonry', GREATEST(
  1,
  LEAST(3, COALESCE((SELECT level FROM castle_buildings h WHERE h.castle_id = c.id AND h.building = 'town-hall'), 1)),
  CASE WHEN EXISTS (
    SELECT 1 FROM castle_forts f, jsonb_array_elements(f.pieces) p
    WHERE f.castle_id = c.id AND (
      (p->>'x')::int < 2 OR (p->>'y')::int < 2
      OR (p->>'x')::int > CASE WHEN p->>'dir' = 'v' THEN 10 ELSE 9 END
      OR (p->>'y')::int > CASE WHEN p->>'dir' = 'h' THEN 10 ELSE 9 END
    )
  ) OR EXISTS (
    SELECT 1 FROM castle_forts f, jsonb_array_elements(f.pieces) p
    WHERE f.castle_id = c.id
    GROUP BY p->>'kind'
    HAVING count(*) > CASE p->>'kind'
      WHEN 'fence' THEN 12 WHEN 'gate' THEN 1 WHEN 'archer-tower' THEN 2 WHEN 'moat' THEN 4 WHEN 'trap' THEN 2 ELSE 0
    END
  ) THEN 3 ELSE 1 END
)
FROM castles c
ON CONFLICT DO NOTHING;

-- Where on the earth a field lies: its middle and its turn, {lat, lng, turn}. Fields cut before this have none.
ALTER TABLE field_places ADD COLUMN geo jsonb;
-- Where the keep stands, near the public point of the castle, for the border of the yard on the map: {lat, lng, turn}.
ALTER TABLE castle_forts ADD COLUMN keep jsonb;

-- A river near a castle used to push its field away, or left the castle without one. A river is a wall now, so such
-- fields are cut again: those that nobody could be found for, and those that lie aside and have no walls on them yet.
UPDATE field_places SET key = key || ':before-0051'
WHERE key LIKE 'castle:%'
  AND (map IS NULL OR ((spot->>'x')::int, (spot->>'y')::int) <> (16000, 16000))
  AND id NOT IN (SELECT place_id FROM castle_forts WHERE pieces <> '[]');
