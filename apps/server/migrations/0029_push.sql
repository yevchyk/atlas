-- Notes that reach the phone while the game is closed (Web Push).

-- The server's own key pair: made once, at the first start. Browsers accept notes signed by it only.
CREATE TABLE push_keys (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  public_key text NOT NULL,
  private_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per browser. It belongs to a session: after a logout the phone hears nothing more.
CREATE TABLE push_subscriptions (
  endpoint text PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX push_subscriptions_player ON push_subscriptions (player_id, created_at DESC);
CREATE INDEX push_subscriptions_session ON push_subscriptions (session_id);
