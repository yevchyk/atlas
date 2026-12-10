-- Castles (issue C1). One per player.
CREATE TABLE castles (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL UNIQUE REFERENCES players (id) ON DELETE CASCADE,
  faction text NOT NULL,
  -- The H3 cell the owner stood in when placing it. Never sent to other players.
  cell text NOT NULL,
  -- Centre of that cell, only for the "no two castles too close" rule (it says nothing the cell does not).
  cell_center geography(Point, 4326) NOT NULL,
  -- Where everyone, the owner included, sees the castle: an allowed point of a coarser cell, not the address.
  public_location geometry(Point, 4326) NOT NULL,
  placed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX castles_cell_center ON castles USING gist (cell_center);
CREATE INDEX castles_public_location ON castles USING gist (public_location);
