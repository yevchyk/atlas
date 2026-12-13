import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type SideInput, unitFromCreature } from "@atlas/battle";
import { type LairConfig, lairConfigSchema, lairStackCap, lairStackCount, periodBounds, planLair } from "@atlas/shared";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import type { Pool, PoolClient } from "../db/pool";
import { playerLairEntries } from "../ugc/creatures";
import { loadObjectsConfig } from "./objects-config";

const file = fileURLToPath(new URL("../../../../content/world/lairs.json", import.meta.url));
let cached: LairConfig | undefined;

export function loadLairConfig(): LairConfig {
  if (!cached) {
    cached = lairConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const creatures = loadContent().creatureById;
    for (const entries of Object.values(cached.byTerrain)) {
      for (const { creature } of entries) {
        if (!creatures.has(creature)) throw new Error(`lairs.json: unknown creature "${creature}"`);
      }
    }
  }
  return cached;
}

export interface LairView {
  id: string;
  cell: string;
  period: number;
  level: number;
  lat: number;
  lng: number;
  terrain: string;
  cleared: boolean;
  stacks: Array<{ creatureId: string; count: number; cap: number; row: "front" | "back"; slot: number }>;
}

/** Ids among `ids` that were cleared this period. */
export async function clearedObjectIds(db: Pool | PoolClient, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { rows } = await db.query<{ object_id: string }>(
    "SELECT object_id FROM world_object_state WHERE object_id = ANY($1::text[]) AND cleared_at IS NOT NULL",
    [ids],
  );
  return new Set(rows.map((r) => r.object_id));
}

/**
 * A lair's garrison as of `now`: line-up fixed by its id, each stack grown lazily since the period began.
 * Null when there is no such lair.
 */
export async function getLair(db: Pool | PoolClient, objectId: string, now = gameNow()): Promise<LairView | null> {
  const { rows } = await db.query<{
    id: string;
    cell: string;
    period: number;
    kind: string;
    level: number;
    lat: number;
    lng: number;
    terrain: string;
    cleared_at: Date | null;
  }>(
    `SELECT o.id, o.cell, o.period, o.kind, o.level, ST_Y(o.location) AS lat, ST_X(o.location) AS lng, g.terrain,
            s.cleared_at
     FROM world_objects o
     JOIN world_cell_generations g ON g.cell = o.cell AND g.period = o.period
     LEFT JOIN world_object_state s ON s.object_id = o.id
     WHERE o.id = $1`,
    [objectId],
  );
  const row = rows[0];
  if (row?.kind !== "lair") return null;
  const config = loadLairConfig();
  const creatures = loadContent().creatureById;
  const { start } = periodBounds(row.period, loadObjectsConfig().config.periodHours);
  const hours = (now - start) / 3_600_000;
  const level = row.level;
  const base = config.byTerrain[row.terrain as keyof typeof config.byTerrain] ?? [];
  const extra = playerLairEntries(
    start,
    base.reduce((sum, entry) => sum + entry.weight, 0),
  );
  const plan = planLair(row.id, row.terrain, level, config, extra);
  let front = 0;
  let back = 0;
  const stacks = plan.map((stack) => {
    const attack = creatures.get(stack.creatureId)?.attack;
    const row = attack === "ranged" || attack === "magic-area" ? ("back" as const) : ("front" as const);
    const slot = row === "back" ? back++ : front++;
    return {
      creatureId: stack.creatureId,
      count: lairStackCount(level, hours, config),
      cap: lairStackCap(level, config),
      row,
      slot,
    };
  });
  return {
    id: row.id,
    cell: row.cell,
    period: row.period,
    level: row.level,
    lat: row.lat,
    lng: row.lng,
    terrain: row.terrain,
    cleared: row.cleared_at !== null,
    stacks,
  };
}

/** The lair as side B of a battle. */
export function lairSide(lair: LairView): SideInput {
  const creatures = loadContent().creatureById;
  return {
    name: "Лігво",
    units: lair.stacks.map((stack, i) => {
      const creature = creatures.get(stack.creatureId);
      if (!creature) throw new Error(`unknown creature ${stack.creatureId}`);
      return unitFromCreature(creature, { id: `lair-${i}`, count: stack.count, row: stack.row, slot: stack.slot });
    }),
  };
}

/** Marks an object as cleared for the rest of its period. Returns false if it was already cleared. */
export async function clearObject(db: Pool | PoolClient, objectId: string, playerId: string | null): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO world_object_state (object_id, cleared_at, cleared_by) VALUES ($1, now(), $2)
     ON CONFLICT (object_id) DO UPDATE SET cleared_at = now(), cleared_by = EXCLUDED.cleared_by
       WHERE world_object_state.cleared_at IS NULL`,
    [objectId, playerId],
  );
  return (rowCount ?? 0) > 0;
}
