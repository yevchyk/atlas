-- Big battles by ticks. The server owns the truth: the engine state never leaves it whole (the random
-- generator and the enemy's plans stay hidden), and missed ticks are played when somebody looks.
CREATE TABLE field_battles (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  scenario text NOT NULL,
  side text NOT NULL CHECK (side IN ('attacker', 'defender')),
  -- 'own': the player's fighters, with losses and rewards; 'scenario': a try-out with the scenario's army.
  army text NOT NULL CHECK (army IN ('own', 'scenario')),
  -- Fighters taken from home, by troop id.
  sent jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
  state jsonb NOT NULL,
  -- [{tick, event}]: everything worth telling, and every blow of the last few ticks.
  events jsonb NOT NULL DEFAULT '[]',
  -- The commander leads the player's side too.
  auto boolean NOT NULL DEFAULT false,
  -- Tick n happens at clock_from + n × the length of a tick (game time). Null while the squads take places.
  clock_from timestamptz,
  -- When the player last looked, and when they were last told something about this battle (real time).
  seen_at timestamptz NOT NULL DEFAULT now(),
  noted_at timestamptz,
  winner text,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX field_battles_player ON field_battles (player_id, created_at DESC);
CREATE INDEX field_battles_active ON field_battles (player_id) WHERE status = 'active';
