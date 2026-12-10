-- What happened to a generated object this period (issue B9): a cleared lair stays gone until the period ends.
-- Objects are redrawn every period with new ids, so this state never outlives its object.
CREATE TABLE world_object_state (
  object_id text PRIMARY KEY REFERENCES world_objects (id) ON DELETE CASCADE,
  cleared_at timestamptz,
  cleared_by uuid REFERENCES players (id) ON DELETE SET NULL
);
