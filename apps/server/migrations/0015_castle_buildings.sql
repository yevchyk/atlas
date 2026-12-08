-- Castle buildings (issue C2). Levels of finished buildings; constructions in progress are lazy:
-- one whose finishes_at has passed counts as built, and is folded into castle_buildings on the next write.
CREATE TABLE castle_buildings (
  castle_id uuid NOT NULL REFERENCES castles (id) ON DELETE CASCADE,
  building text NOT NULL,
  level integer NOT NULL CHECK (level >= 1),
  PRIMARY KEY (castle_id, building)
);

CREATE TABLE castle_construction (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  castle_id uuid NOT NULL REFERENCES castles (id) ON DELETE CASCADE,
  building text NOT NULL,
  level integer NOT NULL CHECK (level >= 1),
  -- What was paid, so a cancel refunds by what it cost then, not by today's prices.
  cost jsonb NOT NULL,
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL,
  -- One construction per building at a time.
  UNIQUE (castle_id, building)
);
