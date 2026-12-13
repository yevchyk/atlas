-- Season winners (issue U14): decided once, lazily, after voting ends. Status only, never power.
CREATE TABLE ugc_season_results (
  season_id text PRIMARY KEY,
  decided_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ugc_season_winners (
  season_id text NOT NULL REFERENCES ugc_season_results (season_id),
  creature_id text NOT NULL REFERENCES ugc_creatures (id),
  place integer NOT NULL CHECK (place >= 1),
  votes integer NOT NULL,
  print_run integer NOT NULL CHECK (print_run >= 1),
  -- Numbered copies handed out so far (1/100, 2/100, …).
  printed integer NOT NULL DEFAULT 0 CHECK (printed >= 0 AND printed <= print_run),
  PRIMARY KEY (season_id, creature_id),
  UNIQUE (season_id, place)
);

-- The copy number of a limited-print card ("7 of 100"), when it is one.
ALTER TABLE player_cards ADD COLUMN print_number integer CHECK (print_number IS NULL OR print_number >= 1);
