-- Recruiting in the castle (issue C4). Cards waiting to be recruited, per creature, as of accrued_at;
-- growth since then is computed lazily from the dwellings' levels, like the castle's income.
ALTER TABLE castles ADD COLUMN recruits jsonb NOT NULL DEFAULT '{}';
