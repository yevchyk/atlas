-- Objects the game generates in world cells (mills, mines, chests...), one set per cell per period.
-- Generation is deterministic (cell + period → same objects); these tables are a cache of it, and the
-- place where object state (captured, emptied) will live in later issues.
CREATE TABLE world_cell_generations (
  cell text NOT NULL,
  period integer NOT NULL,
  terrain text NOT NULL,
  allowed_share double precision NOT NULL,
  -- Hash of the content that shaped this generation; a different hash means redraw.
  rules_hash text NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cell, period)
);

CREATE TABLE world_objects (
  id text PRIMARY KEY,
  cell text NOT NULL,
  period integer NOT NULL,
  kind text NOT NULL,
  level smallint NOT NULL,
  location geometry(Point, 4326) NOT NULL,
  FOREIGN KEY (cell, period) REFERENCES world_cell_generations (cell, period) ON DELETE CASCADE
);

CREATE INDEX world_objects_cell_period ON world_objects (cell, period);
CREATE INDEX world_objects_location ON world_objects USING gist (location);
