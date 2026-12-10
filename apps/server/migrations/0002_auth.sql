-- Accounts and sessions for the alpha: email + password, opaque session tokens.
ALTER TABLE players
  ADD COLUMN email text,
  ADD COLUMN password_hash text;

CREATE UNIQUE INDEX players_email_unique ON players (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE sessions (
  -- sha256 of the token; the token itself only ever lives in the player's cookie
  id text PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX sessions_player_idx ON sessions (player_id);
