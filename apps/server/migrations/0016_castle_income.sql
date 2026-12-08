-- Castle income (issue C3). Lazy: `stored` is what had come in by `accrued_at`; the rest is computed
-- from the buildings' levels (switching rate the moment a construction finished) when someone looks or collects.
ALTER TABLE castles ADD COLUMN stored jsonb NOT NULL DEFAULT '{}';
ALTER TABLE castles ADD COLUMN accrued_at timestamptz;
UPDATE castles SET accrued_at = placed_at;
ALTER TABLE castles ALTER COLUMN accrued_at SET NOT NULL;
