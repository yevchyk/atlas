-- Direct trades between two players (issue M11). An offer moves no resources;
-- accepting it moves both sides in one database transaction, or nothing at all.
CREATE TABLE trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_player uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  to_player uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- What the offering player gives and wants in return, e.g. {"gold": 500} for {"wood": 10}.
  give jsonb NOT NULL,
  want jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  resolved_at timestamptz,
  CHECK (from_player <> to_player)
);

CREATE INDEX trades_to_player ON trades (to_player, status);
CREATE INDEX trades_from_player ON trades (from_player, status);
