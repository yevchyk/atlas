-- The name an owner has given to the castle, put together of the words in content/castle/names.json.
-- Null until then: the castle goes by the name that comes from its id.
ALTER TABLE castles ADD COLUMN name text CHECK (char_length(name) <= 40);
