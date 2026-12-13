-- Player card submissions (issue U6). States and moves: packages/shared/src/ugc/submission.ts.
CREATE TABLE ugc_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'draft' CHECK (
    state IN ('draft', 'submitted', 'ai_rejected', 'pending_review', 'approved', 'rejected', 'withdrawn')
  ),
  draft jsonb NOT NULL,
  art_id uuid REFERENCES ugc_art (id) ON DELETE SET NULL,
  reason text,
  -- What the content filter noticed, for the moderator (issue U7).
  filter_flags jsonb NOT NULL DEFAULT '[]',
  terms_version text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state = 'draft') = (submitted_at IS NULL) OR state = 'withdrawn')
);

CREATE INDEX ugc_submissions_author ON ugc_submissions (author_id, created_at DESC);
CREATE INDEX ugc_submissions_state ON ugc_submissions (state, submitted_at);
