-- Roles for the closed alpha (issue U1): moderators review player cards, admins also manage invites.
ALTER TABLE players
  ADD COLUMN role text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'moderator', 'admin'));
