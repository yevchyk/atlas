-- Terrain of world cells (H3 resolution 9), computed lazily from the imported OSM data
-- the first time a cell is needed, then cached here.
-- The OSM tables themselves (osm_areas, osm_lines, osm_points) are created by osm2pgsql
-- during `pnpm --filter @atlas/server world:import`, not by migrations.
CREATE TABLE world_cells (
  cell text PRIMARY KEY,
  terrain text NOT NULL,
  dominant text,
  reason text NOT NULL,
  measurement jsonb NOT NULL,
  -- Hash of content/world/terrain.json used for this row; a different hash means recompute.
  rules_hash text NOT NULL,
  classified_at timestamptz NOT NULL DEFAULT now()
);
