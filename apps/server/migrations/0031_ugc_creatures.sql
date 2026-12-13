-- Approved player cards as creatures in the game (issue U9).
CREATE TABLE ugc_creatures (
  id text PRIMARY KEY,
  submission_id uuid NOT NULL UNIQUE REFERENCES ugc_submissions (id),
  author_id uuid REFERENCES players (id) ON DELETE SET NULL,
  -- The full creature, validated by creatureSchema; the game reads it like a content file.
  creature jsonb NOT NULL,
  -- hidden: out of new lairs and recruiting until a moderator decides (complaints, U12); removed: for good.
  -- Cards players already own keep working either way.
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'removed')),
  -- Every status change as {"status", "at"}: lairs read the status at their period start, so a change
  -- in the middle of a period never reshuffles lairs that already exist.
  status_log jsonb NOT NULL DEFAULT '[]',
  approved_at timestamptz NOT NULL DEFAULT now()
);
