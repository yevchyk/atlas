-- How many times a castle has moved: the first move is free, later ones wait.
ALTER TABLE castles ADD COLUMN moves integer NOT NULL DEFAULT 0 CHECK (moves >= 0);
