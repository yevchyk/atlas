import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config";
import { runMigrations } from "./db/migrate";
import { createPool } from "./db/pool";

/**
 * `pnpm beta` — the game for real players: one process gives out the built pages and the data, everybody has an
 * account of their own, and nothing made for development is on. See docs/beta.md.
 */
process.env.ATLAS_DEV_MODE = "false";
process.env.NODE_ENV = "production";
process.env.ATLAS_WEB_DIR ??= fileURLToPath(new URL("../../web/dist", import.meta.url));

if (!existsSync(join(process.env.ATLAS_WEB_DIR, "index.html"))) {
  console.error("Немає зібраної гри. Запусти `pnpm beta` з кореня репозиторію: вона спершу її збере.");
  process.exit(1);
}

const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  const { applied } = await runMigrations(pool);
  if (applied.length > 0) console.log(`База оновлена: ${applied.join(", ")}`);
  const { rows } = await pool.query<{ known: boolean }>("SELECT to_regclass('public.osm_areas') IS NOT NULL AS known");
  if (!rows[0]?.known) {
    console.warn(
      "Увага: дані OpenStreetMap не імпортовані. Воду, ліс, колії, кладовища й військові території гра бере з мапи," +
        " а меморіалів і приватних територій там майже немає, тож може поставити щось і там." +
        " Перед чужими людьми зроби `pnpm world:import <файл.osm.pbf>` (README).",
    );
  }
} catch (error) {
  console.error(`База даних не відповідає: ${(error as Error).message}. Чи запущено \`pnpm dev:db\`?`);
  process.exit(1);
} finally {
  await pool.end();
}
console.log(`Атлас: http://localhost:${config.port}`);
await import("./index");
