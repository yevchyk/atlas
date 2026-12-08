import { loadConfig } from "../config";
import { findScenario, runScenario, scenarios } from "../seeds";
import { runMigrations } from "./migrate";
import { createPool } from "./pool";

/** `pnpm seed <scenario>` — migrates, empties game tables and loads a test scenario into DATABASE_URL. */
const name = process.argv[2];
const scenario = name ? findScenario(name) : undefined;

if (!scenario) {
  console.log(name ? `Невідомий сценарій «${name}».` : "Вкажи сценарій: pnpm seed <назва>");
  console.log("Доступні сценарії:");
  for (const s of scenarios) console.log(`  ${s.name} — ${s.description}`);
  process.exit(name ? 1 : 0);
}

const config = loadConfig();
if (!config.devMode) {
  console.error("Сценарії очищають базу. Запускай лише з ATLAS_DEV_MODE=true.");
  process.exit(1);
}

const pool = createPool(config.databaseUrl);
try {
  await runMigrations(pool);
  await runScenario(pool, scenario);
  console.log(`Сценарій «${scenario.name}» завантажено.`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
