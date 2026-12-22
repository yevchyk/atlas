import { buildApp } from "./app";
import { startBattleTimers } from "./battles/queue";
import { loadCastleRules } from "./castle/config";
import { loadConfig } from "./config";
import { loadContent } from "./content";
import { createPool } from "./db/pool";
import { loadFieldContent } from "./field/content";
import { startFieldTimers } from "./field/queue";
import { loadHeroConfig } from "./heroes/config";

const config = loadConfig();
// Refuse to start on content the tests would reject.
loadContent();
loadCastleRules();
loadHeroConfig();
loadFieldContent();
const pool = createPool(config.databaseUrl);
const app = buildApp({ config, pool, logger: true });

const stopTimers: Array<() => Promise<void>> = [];
try {
  stopTimers.push(await startBattleTimers(pool, config.redisUrl, (msg) => app.log.warn(msg)));
  stopTimers.push(await startFieldTimers(pool, config.redisUrl, (msg) => app.log.warn(msg)));
} catch (error) {
  // Battles still progress: missed deadlines are applied whenever a battle is read.
  app.log.warn(`battle timers are off (Redis at ${config.redisUrl}?): ${(error as Error).message}`);
}

app.addHook("onClose", async () => {
  for (const stop of stopTimers) await stop();
  await pool.end();
});

app.listen({ port: config.port, host: config.host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
