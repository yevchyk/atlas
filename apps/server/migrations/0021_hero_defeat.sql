-- A hero whose battle was lost is out until this moment (issue H4). Lazy: back by itself once it passes.
ALTER TABLE heroes ADD COLUMN out_until timestamptz;
