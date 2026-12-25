-- Guests in the yard: whoever comes by may leave a present on the table there, once a day.
CREATE TABLE castle_visits (
  castle_id uuid NOT NULL REFERENCES castles (id) ON DELETE CASCADE,
  guest_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- The day where the game lives
  day date NOT NULL,
  -- content/castle/presents.json
  present text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (castle_id, guest_id, day)
);

CREATE INDEX castle_visits_recent_idx ON castle_visits (castle_id, created_at);
