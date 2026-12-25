-- «Герць»: a friendly battle with a copy of a neighbour's army beside their town hall. `target` is the castle,
-- `owner_id` the neighbour. The score between two players is counted from these battles.
ALTER TABLE field_battles
  DROP CONSTRAINT field_battles_kind_check,
  ADD CONSTRAINT field_battles_kind_check CHECK (kind IN ('scenario', 'lair', 'siege', 'duel'));
CREATE INDEX field_battles_duels ON field_battles (owner_id, player_id) WHERE kind = 'duel';
