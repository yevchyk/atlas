-- Complaints about player cards (issue U12).
CREATE TABLE ugc_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creature_id text NOT NULL REFERENCES ugc_creatures (id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('stolen-art', 'offensive', 'adult', 'politics', 'other')),
  text text,
  -- open until a moderator decides; kept = the card stays, removed = the card was taken out.
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'kept', 'removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES players (id) ON DELETE SET NULL,
  decided_at timestamptz
);

-- One open complaint per player per card.
CREATE UNIQUE INDEX ugc_reports_one_open ON ugc_reports (creature_id, reporter_id) WHERE state = 'open';
CREATE INDEX ugc_reports_reporter_time ON ugc_reports (reporter_id, created_at);
