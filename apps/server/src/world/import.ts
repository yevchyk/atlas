import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Pool } from "../db/pool";

export const osmStyleFile = fileURLToPath(new URL("../../osm/atlas.lua", import.meta.url));

/** True when the osm2pgsql binary is on PATH. */
export async function hasOsm2pgsql(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn("osm2pgsql", ["--version"], { stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

/**
 * Loads an OSM extract (.osm.pbf or .osm) into osm_areas, osm_lines and osm_points with osm2pgsql,
 * replacing whatever was imported before, and clears the terrain cache.
 */
export async function importOsm(pool: Pool, databaseUrl: string, file: string, quiet = false): Promise<void> {
  if (!existsSync(file)) throw new Error(`OSM file not found: ${file}`);
  await pool.query("CREATE EXTENSION IF NOT EXISTS postgis");
  const args = ["--output=flex", `--style=${osmStyleFile}`, "--create", "--slim", "--drop", "-d", databaseUrl, file];
  if (quiet) args.unshift("--log-level=warn");
  await new Promise<void>((resolve, reject) => {
    const child = spawn("osm2pgsql", args, { stdio: quiet ? ["ignore", "ignore", "pipe"] : "inherit" });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => reject(new Error(`cannot run osm2pgsql (is it installed?): ${error.message}`)));
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`osm2pgsql failed (${code}): ${stderr}`))));
  });
  await pool.query("TRUNCATE world_cells");
}
