-- Player resources (issue M8). The wallet holds balances; the ledger records every change.
-- Invariants: a balance is never negative; every balance equals the sum of its ledger deltas.
CREATE TABLE wallets (
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  resource text NOT NULL,
  amount bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (player_id, resource)
);

CREATE TABLE wallet_ledger (
  id bigserial PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- One operation (a collection, a trade) can touch several resources; they share an operation id.
  operation_id uuid NOT NULL,
  resource text NOT NULL,
  delta bigint NOT NULL CHECK (delta <> 0),
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  reason text NOT NULL,
  -- What caused it: an outpost id, a trade id... Free text, for people reading the journal.
  ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wallet_ledger_player_idx ON wallet_ledger (player_id, id DESC);

-- Retried requests must not pay twice: an operation with a key runs at most once per player.
CREATE TABLE wallet_operations (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  idempotency_key text,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX wallet_operations_key ON wallet_operations (player_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
