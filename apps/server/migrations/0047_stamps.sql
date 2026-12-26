-- How many stamps of the city's sights a player has. Which ones, only the player's device knows.
ALTER TABLE players ADD COLUMN stamps integer NOT NULL DEFAULT 0 CHECK (stamps >= 0);
