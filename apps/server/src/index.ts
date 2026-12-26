import { buildApp } from "./app";
import { startBattleTimers } from "./battles/queue";
import { loadCastleRules } from "./castle/config";
import { loadConfig } from "./config";
import { loadContent } from "./content";
import { createPool } from "./db/pool";
import { loadFieldContent } from "./field/content";
import { startNightWatch } from "./field/night";
import { setNoteCarrier } from "./field/notes";
import { startFieldTimers } from "./field/queue";
import { httpTiles } from "./field/tiles";
import { loadHeroConfig } from "./heroes/config";
import { loadMemory, startForgetting } from "./location/forget";
import { loadPlayerConfig } from "./player/config";
import { pushCarrier } from "./push/service";
import { loadChestRules } from "./world/chests";
import { loadFindRules } from "./world/finds";
import { learnGround } from "./world/ground";
import { loadGuards } from "./world/guards-config";

const config = loadConfig();
// Refuse to start on content the tests would reject.
loadContent();
loadCastleRules();
loadHeroConfig();
loadFieldContent();
loadPlayerConfig();
loadChestRules();
loadFindRules();
loadMemory();
loadGuards();
const pool = createPool(config.databaseUrl);
const tiles = httpTiles(config.tilesUrl);
const app = buildApp({ config, pool, tiles, logger: true });
learnGround(pool, tiles, (msg) => app.log.warn(msg));
setNoteCarrier(pushCarrier(pool, config.pushContact, (msg) => app.log.warn(msg)));

const stopTimers: Array<() => Promise<void>> = [];
try {
  stopTimers.push(await startBattleTimers(pool, config.redisUrl, (msg) => app.log.warn(msg)));
  stopTimers.push(await startFieldTimers(pool, config.redisUrl, (msg) => app.log.warn(msg)));
} catch (error) {
  // Battles still progress: missed deadlines are applied whenever a battle is read.
  app.log.warn(`battle timers are off (Redis at ${config.redisUrl}?): ${(error as Error).message}`);
}

stopTimers.push(startNightWatch(pool, tiles, (msg) => app.log.warn(msg)));
stopTimers.push(startForgetting(pool, (msg) => app.log.warn(msg)));

app.addHook("onClose", async () => {
  for (const stop of stopTimers) await stop();
  await pool.end();
});

// Lets go of the port and the database when the game is stopped or updated.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}

app.listen({ port: config.port, host: config.host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
