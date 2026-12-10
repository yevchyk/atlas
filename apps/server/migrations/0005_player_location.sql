-- Where each player is now: one row per player, overwritten on every report.
-- Privacy (CLAUDE.md rule 7): only the current H3 cell (~0.1 km²), never coordinates, never a history.
CREATE TABLE player_location (
  player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  cell text NOT NULL,
  source text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The set of objects a player currently sees (issue M7). One row per player, replaced when it is rebuilt.
CREATE TABLE player_views (
  player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  window_index integer NOT NULL,
  period integer NOT NULL,
  center_cell text NOT NULL,
  object_ids text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
