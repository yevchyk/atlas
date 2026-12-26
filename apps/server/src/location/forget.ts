import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Memory, memorySchema } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { startRounds } from "../util/rounds";
import { loadGuards } from "../world/guards-config";

const file = fileURLToPath(new URL("../../../../content/world/memory.json", import.meta.url));
let cached: Memory | undefined;
export function loadMemory(): Memory {
  cached ??= memorySchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

/** The field of a battle whose place is forgotten. No map has this name. */
export const FORGOTTEN = "forgotten";
const HOUR = 3_600_000;

/**
 * What has happened stays, where it happened goes. A battle at a lair or a sight needs its streets as long as somebody
 * may look at it again; later they would only tell where a player walks and when. The same goes for jumps the server
 * refused, and for guards nobody has come back to.
 */
export async function forgetPlaces(pool: Pool, now = Date.now()): Promise<void> {
  const before = new Date(now - loadMemory().placeDays * 24 * HOUR);
  await pool.query(
    `UPDATE field_battles
     SET target = NULL, place_id = NULL, events = '[]', film = '[]',
         plan = plan || jsonb_build_object('map', $2::text, 'name', plan->'defender'->'name'),
         state = jsonb_set(state, '{map}', to_jsonb($2::text))
     WHERE kind IN ('lair', 'guard') AND status = 'finished' AND target IS NOT NULL AND finished_at < $1`,
    [before, FORGOTTEN],
  );
  await pool.query(
    `UPDATE battles SET target_id = ''
     WHERE kind = 'lair' AND status = 'finished' AND target_id <> '' AND finished_at < $1`,
    [before],
  );
  // The streets themselves: a lair stands for a day or two, and those of a sight can be cut again.
  await pool.query(
    `DELETE FROM field_places p WHERE (p.key LIKE 'lair:%' OR p.key LIKE 'guard:%') AND p.created_at < $1
       AND NOT EXISTS (SELECT 1 FROM field_battles b WHERE b.place_id = p.id)`,
    [before],
  );
  await pool.query("DELETE FROM movement_flags WHERE created_at < $1", [before]);
  await pool.query("DELETE FROM guards WHERE changed_at < $1", [
    new Date(now - loadGuards().rules.keepDays * 24 * HOUR),
  ]);
}

/** Forgets when the server starts and a few times a day. */
export const startForgetting = (pool: Pool, log: (msg: string) => void): (() => Promise<void>) =>
  startRounds(
    6 * HOUR,
    () => forgetPlaces(pool),
    (error) => log(`old places are not forgotten yet: ${error.message}`),
    { now: true },
  );
