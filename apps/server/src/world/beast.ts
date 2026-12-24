import {
  beastLevel,
  cellCenter,
  cellOf,
  cellSeed,
  cellsWithinRadius,
  type LatLng,
  parentCell,
  REGION_CELL_RESOLUTION,
} from "@atlas/shared";
import type { Pool } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { placeInCell } from "./forbidden";
import { getCellObjects, type WorldObject } from "./generation";

/** Half a district and a bit more, metres. */
const DISTRICT = 1700;
/** So many cells are tried before a district is left without a beast for this period. */
const TRIES = 8;

/**
 * The beast of the day: one in every district (a region cell), the same for everybody, in another place with every
 * period of objects. It is a lair of the last level, so whoever comes first and wins takes it.
 */
export async function beastAround(pool: Pool, point: LatLng, period: number): Promise<WorldObject | null> {
  const district = parentCell(cellOf(point), REGION_CELL_RESOLUTION);
  const level = beastLevel(loadFieldContent().campaign.lair);
  const cells = cellsWithinRadius(cellCenter(district), DISTRICT)
    .filter((cell) => parentCell(cell, REGION_CELL_RESOLUTION) === district)
    .map((cell) => ({ cell, order: cellSeed(cell, period, "beast") }))
    .sort((a, b) => a.order - b.order || a.cell.localeCompare(b.cell))
    .slice(0, TRIES);
  const ids = cells.map(({ cell }) => `${cell}-${period}-beast`);
  const { rows } = await pool.query<WorldObject & { cleared: boolean }>(
    `SELECT o.id, o.cell, o.period, o.kind, o.level, ST_Y(o.location) AS lat, ST_X(o.location) AS lng,
            s.cleared_at IS NOT NULL AS cleared
     FROM world_objects o LEFT JOIN world_object_state s ON s.object_id = o.id
     WHERE o.id = ANY($1::text[]) LIMIT 1`,
    [ids],
  );
  if (rows[0]) return rows[0].cleared ? null : rows[0];
  for (const [i, { cell, order }] of cells.entries()) {
    const spot = (await placeInCell(pool, cell, { count: 1, seed: order })).points[0];
    if (!spot) continue;
    // The cell must be drawn first: a lair looks up the terrain of its place there.
    await getCellObjects(pool, cell, period);
    const beast: WorldObject = { id: ids[i] as string, cell, period, kind: "lair", level, ...spot };
    await pool.query(
      `INSERT INTO world_objects (id, cell, period, kind, level, location)
       VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)) ON CONFLICT (id) DO NOTHING`,
      [beast.id, cell, period, beast.kind, level, spot.lng, spot.lat],
    );
    return beast;
  }
  return null;
}
