import { resolve } from "node:path";
import { loadConfig } from "../config";
import { runMigrations } from "../db/migrate";
import { createPool } from "../db/pool";
import { importOsm } from "./import";

/**
 * `pnpm --filter @atlas/server world:import <file.osm.pbf>` — loads an OSM extract into DATABASE_URL.
 * Needs osm2pgsql on PATH (apt install osm2pgsql / brew install osm2pgsql).
 * Try it with the test extract: apps/server/test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf
 */
const file = process.argv[2];
if (!file) {
  console.error("usage: world:import <file.osm.pbf>");
  process.exit(1);
}

const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  await runMigrations(pool);
  const started = Date.now();
  await importOsm(pool, config.databaseUrl, resolve(process.env.INIT_CWD ?? process.cwd(), file));
  const { rows } = await pool.query<{ areas: number; lines: number; points: number }>(
    `SELECT (SELECT count(*) FROM osm_areas)::int AS areas, (SELECT count(*) FROM osm_lines)::int AS lines,
            (SELECT count(*) FROM osm_points)::int AS points`,
  );
  console.log(`imported in ${((Date.now() - started) / 1000).toFixed(1)} s:`, rows[0]);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
