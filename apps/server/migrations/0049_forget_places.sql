-- Where a player has been is not the game's business once the thing is done. Until now the journal of the purse kept
-- the cell of every opened chest for ever, and together with the time that was a map of somebody's walks. Chests go
-- to the first who comes (world_object_state), so nothing here is needed to give one out only once.
UPDATE wallet_ledger SET ref = NULL WHERE ref LIKE 'chest:%';
UPDATE wallet_operations SET idempotency_key = NULL
  WHERE idempotency_key LIKE 'chest:%' OR idempotency_key LIKE 'find:%';
UPDATE world_object_state SET cleared_by = NULL WHERE cleared_by IS NOT NULL;
COMMENT ON COLUMN world_object_state.cleared_by IS 'Not written any more: who was where is nobody''s business.';

-- Notes and fallen bands name the lair without its street.
UPDATE notes n SET title = b.plan->'defender'->>'name'
  FROM field_battles b WHERE n.kind = 'battle' AND n.ref = b.id::text AND b.kind = 'lair' AND b.plan IS NOT NULL;
UPDATE army_bands SET fallen_where = split_part(fallen_where, ', ', 1) WHERE fallen_where LIKE '%, %';
