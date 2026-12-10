-- Hero skill branches are put off for now (owner's decision, 2026-12-09); they will come back later.
-- (0020 added the column; it stays in the history so migrations keep their numbers.)
ALTER TABLE heroes DROP COLUMN IF EXISTS skills;
