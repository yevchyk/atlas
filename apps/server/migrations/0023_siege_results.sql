-- Siege consequences (issue C9).
ALTER TABLE castles ADD COLUMN damaged jsonb NOT NULL DEFAULT '[]';
ALTER TABLE castles ADD COLUMN debuff_until timestamptz;
ALTER TABLE castles ADD COLUMN shield_until timestamptz;

-- One row per won siege: the lock that makes its consequences happen once, and what they were.
CREATE TABLE siege_results (
  battle_id uuid PRIMARY KEY REFERENCES battles (id) ON DELETE CASCADE,
  castle_id uuid NOT NULL REFERENCES castles (id) ON DELETE CASCADE,
  attacker_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  plunder jsonb NOT NULL DEFAULT '{}',
  damaged jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
