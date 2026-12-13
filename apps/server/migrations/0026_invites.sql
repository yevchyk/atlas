-- Invite codes for the closed alpha (issue U2). Registration needs one when ATLAS_INVITE_ONLY=true.
CREATE TABLE invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  created_by uuid REFERENCES players (id) ON DELETE SET NULL,
  uses_left integer NOT NULL CHECK (uses_left >= 0),
  max_uses integer NOT NULL CHECK (max_uses >= 1),
  expires_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invite_uses (
  invite_id uuid NOT NULL REFERENCES invites (id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invite_id, player_id)
);
