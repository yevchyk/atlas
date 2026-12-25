-- What a player has staked on a ready battle: a stronger enemy for a richer victory (content/battle/campaign.json).
ALTER TABLE field_battles ADD COLUMN stake text;
-- The first battle is played on the phone; the captain's gift for winning it is given once.
ALTER TABLE players ADD COLUMN lesson_at timestamptz;
