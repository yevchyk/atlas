-- What a playable beta needs: daily limits against farming, and notes about problems.

-- How many bands a player has met and how many practice battles have paid, in the current turn (a turn is a number
-- of whole periods since 1970). A count says nothing about where the player has been.
ALTER TABLE army_players
  ADD COLUMN wild_turn integer NOT NULL DEFAULT 0,
  ADD COLUMN wild_count integer NOT NULL DEFAULT 0,
  ADD COLUMN drill_day integer NOT NULL DEFAULT 0,
  ADD COLUMN drill_count integer NOT NULL DEFAULT 0;

-- A castle now belongs to the nation of its owner. Castles whose owner has already built a faction building keep theirs.
UPDATE castles c
SET faction = CASE a.nation WHEN 'zona' THEN 'iron-guild' ELSE 'grove-wardens' END
FROM army_players a
WHERE a.player_id = c.owner_id
  AND NOT EXISTS (
    SELECT 1 FROM castle_buildings b
    WHERE b.castle_id = c.id AND b.building IN ('grove-dwelling-1', 'iron-workshop-1')
  )
  AND NOT EXISTS (
    SELECT 1 FROM castle_construction q
    WHERE q.castle_id = c.id AND q.building IN ('grove-dwelling-1', 'iron-workshop-1')
  );

-- «Повідомити про проблему»: what a player wrote and on which screen. No location is kept.
CREATE TABLE problem_reports (
  id bigserial PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  text text NOT NULL,
  screen text NOT NULL,
  device text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
CREATE INDEX problem_reports_player_idx ON problem_reports (player_id, created_at);
