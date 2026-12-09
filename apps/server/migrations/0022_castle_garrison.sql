-- Castle garrison (issue C8): cards that defend the castle, placed like a squad. They are busy in defence:
-- not in the squad and not heroes.
ALTER TABLE castles ADD COLUMN garrison jsonb NOT NULL DEFAULT '[]';
