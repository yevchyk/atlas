import {
  type CellId,
  cellEdgeMeters,
  cellSeed,
  cellsWithinRadius,
  distanceMeters,
  type LatLng,
  periodOf,
  planCell,
} from "@atlas/shared";
import { type Pool, withTransaction } from "../db/pool";
import { mapLimit } from "../util/map-limit";
import { placeInCell } from "./forbidden";
import { clearedObjectIds } from "./lairs";
import { loadObjectsConfig } from "./objects-config";
import { getCellTerrain } from "./terrain";

export interface WorldObject {
  id: string;
  cell: CellId;
  period: number;
  kind: string;
  level: number;
  lat: number;
  lng: number;
}

export interface CellObjects {
  cell: CellId;
  period: number;
  terrain: string;
  allowedShare: number;
  objects: WorldObject[];
}

/** The current generation period. */
export function currentPeriod(now = Date.now()): number {
  return periodOf(now, loadObjectsConfig().config.periodHours);
}

/**
 * Draws a cell's objects for a period, without touching the cache. Deterministic:
 * kinds and levels come from the seeded planner, positions from seeded PostGIS sampling
 * of the cell's allowed (non-forbidden) area.
 */
export async function generateCell(pool: Pool, cell: CellId, period: number): Promise<CellObjects> {
  const { config } = loadObjectsConfig();
  const terrain = await getCellTerrain(pool, cell);
  const maxCount = Math.max(...config.perCell.counts);
  const placement = await placeInCell(pool, cell, { count: maxCount, seed: cellSeed(cell, period, "positions") });
  const plan = planCell({ cell, period, terrain: terrain.terrain, allowedShare: placement.allowedShare }, config);
  const objects = plan.slice(0, placement.points.length).map((planned, index) => {
    const point = placement.points[index] as LatLng;
    return { ...planned, cell, period, lat: point.lat, lng: point.lng };
  });
  const allowedShare = Math.round(placement.allowedShare * 10_000) / 10_000;
  return { cell, period, terrain: terrain.terrain, allowedShare, objects };
}

async function readCached(pool: Pool, cell: CellId, period: number, hash: string): Promise<CellObjects | null> {
  const generation = await pool.query<{ terrain: string; allowed_share: number }>(
    "SELECT terrain, allowed_share FROM world_cell_generations WHERE cell = $1 AND period = $2 AND rules_hash = $3",
    [cell, period, hash],
  );
  const row = generation.rows[0];
  if (!row) return null;
  const objects = await pool.query<WorldObject>(
    `SELECT id, cell, period, kind, level, ST_Y(location) AS lat, ST_X(location) AS lng
     FROM world_objects WHERE cell = $1 AND period = $2 AND player_id IS NULL ORDER BY id`,
    [cell, period],
  );
  return { cell, period, terrain: row.terrain, allowedShare: Number(row.allowed_share), objects: objects.rows };
}

/**
 * A cell's objects for a period: from the cache, or generated and stored on first request.
 * Safe under concurrency: two requests for the same fresh cell store it once and return the same objects.
 */
export async function getCellObjects(pool: Pool, cell: CellId, period = currentPeriod()): Promise<CellObjects> {
  const { hash } = loadObjectsConfig();
  const cached = await readCached(pool, cell, period, hash);
  if (cached) return cached;

  const generated = await generateCell(pool, cell, period);
  const stored = await withTransaction(pool, async (client) => {
    await client.query("DELETE FROM world_cell_generations WHERE cell = $1 AND period = $2 AND rules_hash <> $3", [
      cell,
      period,
      hash,
    ]);
    const inserted = await client.query(
      `INSERT INTO world_cell_generations (cell, period, terrain, allowed_share, rules_hash)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (cell, period) DO NOTHING RETURNING cell`,
      [cell, period, generated.terrain, generated.allowedShare, hash],
    );
    if (inserted.rowCount === 0) return false;
    for (const object of generated.objects) {
      await client.query(
        `INSERT INTO world_objects (id, cell, period, kind, level, location)
         VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326))`,
        [object.id, cell, period, object.kind, object.level, object.lng, object.lat],
      );
    }
    // Old periods of this cell are history now.
    await client.query("DELETE FROM world_cell_generations WHERE cell = $1 AND period < $2 - 1", [cell, period]);
    return true;
  });
  if (stored) return generated;
  return (await readCached(pool, cell, period, hash)) ?? generated;
}

/**
 * Objects within `radiusMeters` of a point (by the object's own position) for a period.
 * Recent periods come from the cache; older ones are redrawn on the fly without storing them.
 */
export async function objectsWithin(
  pool: Pool,
  point: LatLng,
  radiusMeters: number,
  period: number,
  now = Date.now(),
): Promise<NearbyObject[]> {
  // Cells whose centre is a bit outside the radius can still hold objects inside it.
  const cells = cellsWithinRadius(point, radiusMeters + 2 * cellEdgeMeters());
  const recent = period >= currentPeriod(now) - 1;
  const results = await mapLimit(cells, 4, (cell) =>
    recent ? getCellObjects(pool, cell, period) : generateCell(pool, cell, period),
  );
  return results
    .flatMap((c) => c.objects)
    .map((o) => ({ ...o, distance: Math.round(distanceMeters(point, o)) }))
    .filter((o) => o.distance <= radiusMeters)
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
}

export interface NearbyObject extends WorldObject {
  /** Meters from the asking point. */
  distance: number;
}

/** All objects in cells within `radiusMeters` of a point, nearest first. */
export async function getObjectsAround(
  pool: Pool,
  point: LatLng,
  radiusMeters: number,
  period = currentPeriod(),
): Promise<{ cells: CellObjects[]; objects: NearbyObject[] }> {
  const cells = await mapLimit(cellsWithinRadius(point, radiusMeters), 4, (cell) => getCellObjects(pool, cell, period));
  const all = cells.flatMap((c) => c.objects);
  const cleared = await clearedObjectIds(
    pool,
    all.map((o) => o.id),
  );
  const objects = all
    .filter((o) => !cleared.has(o.id))
    .map((o) => ({ ...o, distance: Math.round(distanceMeters(point, o)) }))
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return { cells, objects };
}
