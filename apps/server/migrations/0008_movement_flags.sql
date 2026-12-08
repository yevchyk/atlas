-- Refused movements (issue M10), for reviewing suspected spoofing later.
-- Cells only (≈0.1 km²), never coordinates: enough to judge a jump, nothing more.
CREATE TABLE movement_flags (
  id bigserial PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  from_cell text NOT NULL,
  to_cell text NOT NULL,
  distance_meters integer NOT NULL,
  elapsed_seconds integer NOT NULL,
  speed_mps real NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX movement_flags_player ON movement_flags (player_id, created_at DESC);
