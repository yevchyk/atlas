-- A battle against beasts can stand still: since when. Its clock is moved on when it goes on.
ALTER TABLE field_battles ADD COLUMN paused_at timestamptz;
