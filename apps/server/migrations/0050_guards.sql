-- «Варта»: sights of the city that neighbours contend for. Only what players have changed is written down, and never
-- who has changed it: a place and a time with a name beside them would be a map of somebody's walks.
CREATE TABLE guards (
  -- The name of the sight on the map and where it is, to half a street.
  sight text PRIMARY KEY,
  location geography(Point, 4326) NOT NULL,
  -- Who stands there now; no nation, nobody.
  nation text CHECK (nation IN ('volnytsia', 'kniazivstvo', 'zona')),
  strength smallint CHECK (strength > 0),
  -- What the city still thinks, until its next news.
  seen_nation text CHECK (seen_nation IN ('volnytsia', 'kniazivstvo', 'zona')),
  seen_strength smallint CHECK (seen_strength > 0),
  changed_at timestamptz NOT NULL,
  CHECK ((nation IS NULL) = (strength IS NULL)),
  CHECK ((seen_nation IS NULL) = (seen_strength IS NULL))
);
CREATE INDEX guards_location ON guards USING gist (location);

-- How many times a player has stood guard on a day; not where.
ALTER TABLE army_players
  ADD COLUMN guard_day integer NOT NULL DEFAULT 0,
  ADD COLUMN guard_count integer NOT NULL DEFAULT 0;

ALTER TABLE field_battles
  DROP CONSTRAINT field_battles_kind_check,
  ADD CONSTRAINT field_battles_kind_check CHECK (kind IN ('scenario', 'lair', 'siege', 'duel', 'guard'));
