-- Hero skills (issue H2): skill id → rank.
ALTER TABLE heroes ADD COLUMN skills jsonb NOT NULL DEFAULT '{}';
