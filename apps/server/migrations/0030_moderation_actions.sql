-- Moderation log (issue U8): every decision on a player's card, who made it and why.
CREATE TABLE moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES ugc_submissions (id) ON DELETE CASCADE,
  moderator_id uuid REFERENCES players (id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('approve', 'reject')),
  reason text,
  -- Name or lore the moderator changed on approval: { "name": [before, after], ... }
  edits jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX moderation_actions_submission ON moderation_actions (submission_id, created_at);

ALTER TABLE ugc_submissions ADD COLUMN decided_by uuid REFERENCES players (id) ON DELETE SET NULL;
