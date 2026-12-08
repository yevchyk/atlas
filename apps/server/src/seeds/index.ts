import type { Pool } from "../db/pool";
import { emptyPlayer } from "./empty-player";
import { richPlayer } from "./rich-player";
import type { SeedScenario } from "./types";

/** Every scenario available to `pnpm seed <name>`. Add new ones here. */
export const scenarios: SeedScenario[] = [emptyPlayer, richPlayer];

export function findScenario(name: string): SeedScenario | undefined {
  return scenarios.find((scenario) => scenario.name === name);
}

/** Empties every game table. Keeps migrations, PostGIS metadata and the imported OSM data (osm_*, osm2pgsql_*). */
export async function resetDatabase(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name NOT IN ('schema_migrations', 'spatial_ref_sys')
       AND table_name NOT LIKE 'osm\\_%' AND table_name NOT LIKE 'osm2pgsql\\_%'`,
  );
  if (rows.length === 0) return;
  const list = rows.map((row) => `"${row.table_name}"`).join(", ");
  await pool.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export async function runScenario(pool: Pool, scenario: SeedScenario): Promise<void> {
  await resetDatabase(pool);
  await scenario.run(pool);
}
