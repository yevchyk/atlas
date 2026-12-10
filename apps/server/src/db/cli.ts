import { loadConfig } from "../config";
import { runMigrations } from "./migrate";
import { createPool } from "./pool";

/** `pnpm --filter @atlas/server migrate` — applies pending migrations to DATABASE_URL. */
const config = loadConfig();
const pool = createPool(config.databaseUrl);

try {
  const { applied, skipped } = await runMigrations(pool);
  console.log(`migrations: ${applied.length} applied, ${skipped.length} already done`);
  for (const name of applied) console.log(`  + ${name}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
