-- What the game knows of the ground where no OpenStreetMap extract has been imported: the same three tables, filled
-- tile by tile from the map the phone draws. A tile is about 1.5 km wide, so it tells nothing about a player.
CREATE TABLE map_tiles (
  x integer NOT NULL,
  y integer NOT NULL,
  loaded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (x, y)
);

CREATE TABLE map_areas (
  osm_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tags jsonb NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX map_areas_geom ON map_areas USING gist (geom);

CREATE TABLE map_lines (
  osm_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tags jsonb NOT NULL,
  geom geometry(MultiLineString, 4326) NOT NULL
);
CREATE INDEX map_lines_geom ON map_lines USING gist (geom);

CREATE TABLE map_points (
  osm_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tags jsonb NOT NULL,
  geom geometry(Point, 4326) NOT NULL
);
CREATE INDEX map_points_geom ON map_points USING gist (geom);
