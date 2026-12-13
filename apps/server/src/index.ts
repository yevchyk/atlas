import { buildApp } from "./app";
import { startBattleTimers } from "./battles/queue";
import { loadCastleRules } from "./castle/config";
import { loadConfig } from "./config";
import { loadContent } from "./content";
import { createPool } from "./db/pool";
import { loadHeroConfig } from "./heroes/config";
import { refreshPlayerCreatures } from "./ugc/creatures";

const config = loadConfig();
// Refuse to start on content the tests would reject.
loadContent();
loadCastleRules();
loadHeroConfig();
const pool = createPool(config.databaseUrl);
const app = buildApp({ config, pool, logger: true });

try {
  const count = await refreshPlayerCreatures(pool);
  app.log.info(`player creatures loaded: ${count}`);
} catch (error) {
  app.log.warn(`player creatures not loaded (run pnpm migrate?): ${(error as Error).message}`);
}

let stopTimers: (() => Promise<void>) | undefined;
try {
  stopTimers = await startBattleTimers(pool, config.redisUrl, (msg) => app.log.warn(msg));
} catch (error) {
  // Battles still progress: missed deadlines are applied whenever a battle is read.
  app.log.warn(`battle timers are off (Redis at ${config.redisUrl}?): ${(error as Error).message}`);
}

app.addHook("onClose", async () => {
  await stopTimers?.();
  await pool.end();
});

app.listen({ port: config.port, host: config.host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
