import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createPool } from "./db/pool";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = buildApp({ config, pool, logger: true });

app.addHook("onClose", async () => {
  await pool.end();
});

app.listen({ port: config.port, host: config.host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
