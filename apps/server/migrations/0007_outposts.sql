-- Outposts (issue M9). Storage is lazy: `stored` holds what had accrued by `accrued_at`;
-- everything after that is computed from the objects around the outpost when someone looks or collects.
CREATE TABLE outposts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  cell text NOT NULL,
  -- A point in the allowed part of the cell, not where the player stood: placing an outpost
  -- at home must not reveal the home's exact address to other players.
  location geometry(Point, 4326) NOT NULL,
  stored jsonb NOT NULL DEFAULT '{}',
  accrued_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One outpost per cell, whoever owns it.
CREATE UNIQUE INDEX outposts_cell ON outposts (cell);
CREATE INDEX outposts_owner ON outposts (owner_id);
CREATE INDEX outposts_location ON outposts USING gist (location);

-- How many outposts a player has ever placed: the first one is free, and losing it must not make the next free too.
ALTER TABLE players ADD COLUMN outposts_placed integer NOT NULL DEFAULT 0;
