-- What stands on the common of a castle town: a list of things by place, null for an empty one
-- (content/castle/decor.json). What the player has earned is counted from their deeds, it is not kept here.
ALTER TABLE castles ADD COLUMN decor jsonb NOT NULL DEFAULT '[]';
