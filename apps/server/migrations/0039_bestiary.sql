-- Whom a player has met, fought and beaten: by troop, {"felled": fighters killed, "won": battles won over them}.
-- Kinds only: no places and no times, so it tells nothing about where the player walks.
ALTER TABLE army_players ADD COLUMN bestiary jsonb NOT NULL DEFAULT '{}';
UPDATE army_players SET bestiary = coalesce(
  (SELECT jsonb_object_agg(key, '{"felled": 0, "won": 0}'::jsonb) FROM jsonb_each(army)), '{}');
