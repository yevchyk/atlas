-- Art uploaded by players for their cards (issue U5). The bytes live in the art storage, keyed by id.
CREATE TABLE ugc_art (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  mime text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes integer NOT NULL CHECK (bytes > 0),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  -- Becomes true when a card using this art is approved; until then only the owner and moderators see it.
  public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ugc_art_owner_time ON ugc_art (owner_id, created_at);
