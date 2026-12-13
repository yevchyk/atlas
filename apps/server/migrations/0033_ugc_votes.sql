-- Season votes for player cards (issue U13). Seasons themselves are data: content/ugc/seasons.json.
CREATE TABLE ugc_votes (
  season_id text NOT NULL,
  voter_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  creature_id text NOT NULL REFERENCES ugc_creatures (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, voter_id, creature_id)
);

CREATE INDEX ugc_votes_count ON ugc_votes (season_id, creature_id);
