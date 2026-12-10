import { type BuildingLevels, castleHealing, settleConstruction } from "@atlas/shared";
import { loadContent } from "../content";
import type { Pool, PoolClient } from "../db/pool";

/**
 * How fast a player's wounded creatures heal: the base rate from content/cards.json plus what the
 * castle's buildings add (a finished infirmary counts at once, lazily). Without a castle, the base rate.
 *
 * Healing is lazy and uses the rate at the moment it is read, so an infirmary finished an hour ago
 * also speeds up the hour before it, until the next save of the card. A small, player-friendly error.
 */
export async function healingPerHour(db: Pool | PoolClient, playerId: string, now: number): Promise<number> {
  const { cards, buildings } = loadContent();
  const castle = await db.query<{ id: string; damaged: string[] }>(
    "SELECT id, damaged FROM castles WHERE owner_id = $1",
    [playerId],
  );
  const castleId = castle.rows[0]?.id;
  const damaged = new Set(castle.rows[0]?.damaged ?? []);
  if (!castleId) return cards.healing.perHour;
  const levels = await db.query<{ building: string; level: number }>(
    "SELECT building, level FROM castle_buildings WHERE castle_id = $1",
    [castleId],
  );
  const queue = await db.query<{ building: string; level: number; started_at: Date; finishes_at: Date }>(
    "SELECT building, level, started_at, finishes_at FROM castle_construction WHERE castle_id = $1",
    [castleId],
  );
  const settled = settleConstruction(
    Object.fromEntries(levels.rows.map((r) => [r.building, r.level])) as BuildingLevels,
    queue.rows.map((r) => ({
      building: r.building,
      level: r.level,
      startedAt: r.started_at.getTime(),
      finishesAt: r.finishes_at.getTime(),
    })),
    now,
  );
  // A building damaged in a siege does not heal anyone until repaired.
  const working = Object.fromEntries(Object.entries(settled.levels).filter(([id]) => !damaged.has(id)));
  return cards.healing.perHour + castleHealing(buildings, working);
}
