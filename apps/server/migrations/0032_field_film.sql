-- The latest ticks of a battle as they looked, for those who come back to it (packages/battle/src/field/film.ts).
ALTER TABLE field_battles ADD COLUMN film jsonb NOT NULL DEFAULT '[]';
