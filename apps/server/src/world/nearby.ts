import {
  type CellId,
  cellCenter,
  cellOf,
  cellSeed,
  cellSteps,
  distanceMeters,
  type LatLng,
  lairArmy,
  type NearbyObjectView,
  type NearbyResponse,
  nearbyCells,
  seedFromString,
  type Terrain,
  windowOf,
} from "@atlas/shared";
import { gameSources } from "../army/forge";
import type { Pool } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { beastAround } from "./beast";
import { placeInCell } from "./forbidden";
import { currentPeriod, getCellObjects, getObjectsAround, type WorldObject } from "./generation";
import { handfulFor, handfulsTaken } from "./handfuls";
import { clearedObjectIds } from "./lairs";
import { loadNearbyConfig } from "./nearby-config";

interface View {
  windowIndex: number;
  period: number;
  centerCell: string;
  objectIds: string[];
}

async function readView(pool: Pool, playerId: string): Promise<View | null> {
  const { rows } = await pool.query<{
    window_index: number;
    period: number;
    center_cell: string;
    object_ids: string[];
  }>("SELECT window_index, period, center_cell, object_ids FROM player_views WHERE player_id = $1", [playerId]);
  const row = rows[0];
  return row
    ? { windowIndex: row.window_index, period: row.period, centerCell: row.center_cell, objectIds: row.object_ids }
    : null;
}

/** The N nearest objects to a point, widening the search when the area is sparse. */
async function nearestObjects(pool: Pool, point: LatLng, period: number, count: number): Promise<WorldObject[]> {
  const config = loadNearbyConfig();
  let radius = config.searchRadiusMeters;
  for (;;) {
    const { objects } = await getObjectsAround(pool, point, radius, period);
    if (objects.length >= count || radius >= config.maxSearchRadiusMeters) {
      return withAlways(objects, count, config.always);
    }
    radius = Math.min(config.maxSearchRadiusMeters, radius * 2);
  }
}

/** The first `count` of a list, with the nearest one of every kind in `always` in it, however far down it stands. */
export function withAlways<T extends { kind: string }>(
  nearest: readonly T[],
  count: number,
  always: readonly string[],
): T[] {
  const chosen = nearest.slice(0, count);
  const missing = always
    .filter((kind) => !chosen.some((o) => o.kind === kind))
    .flatMap((kind) => nearest.find((o) => o.kind === kind) ?? []);
  // Those of a kind that is asked for stay; the farthest of the others make room.
  for (let i = chosen.length - 1; i >= 0 && chosen.length + missing.length > count; i--) {
    if (!always.includes(chosen[i]?.kind ?? "")) chosen.splice(i, 1);
  }
  return [...chosen, ...missing].slice(0, count);
}

/** Who lives in the lairs of a list: a name and a face for the map. */
async function lairFaces(
  pool: Pool,
  objects: readonly WorldObject[],
): Promise<Map<string, Pick<NearbyObjectView, "name" | "face" | "beast">>> {
  const lairs = objects.filter((o) => o.kind === "lair");
  if (lairs.length === 0) return new Map();
  const [{ troops, wilds }, { rows }] = await Promise.all([
    gameSources(pool),
    pool.query<{ cell: string; period: number; terrain: Terrain }>(
      "SELECT cell, period, terrain FROM world_cell_generations WHERE cell = ANY($1::text[])",
      [lairs.map((o) => o.cell)],
    ),
  ]);
  const { lair: rules } = loadFieldContent().campaign;
  return new Map(
    lairs.map(({ id, level, cell, period }) => {
      const terrain = rows.find((r) => r.cell === cell && r.period === period)?.terrain ?? "meadow";
      const { name, face, beast } = lairArmy({ id, level, terrain }, troops, wilds, rules);
      return [id, { name, face, ...(beast ? { beast: true } : {}) }];
    }),
  );
}

/** The lair that was put here for this player alone, or a new one when they need it. Null when they do not. */
async function noviceLair(
  pool: Pool,
  playerId: string,
  point: LatLng,
  period: number,
  around: readonly WorldObject[],
): Promise<WorldObject | null> {
  const { novice } = loadNearbyConfig();
  const { rows } = await pool.query<WorldObject & { cleared: boolean }>(
    `SELECT o.id, o.cell, o.period, o.kind, o.level, ST_Y(o.location) AS lat, ST_X(o.location) AS lng,
            s.cleared_at IS NOT NULL AS cleared
     FROM world_objects o LEFT JOIN world_object_state s ON s.object_id = o.id
     WHERE o.player_id = $1 AND o.period = $2 LIMIT 1`,
    [playerId, period],
  );
  if (rows[0]) return rows[0].cleared ? null : rows[0];
  const near = (o: LatLng) => distanceMeters(point, o) <= novice.maxMeters;
  if (around.some((o) => o.kind === novice.kind && o.level === novice.level && near(o))) return null;
  const beaten = await pool.query(
    "SELECT 1 FROM field_battles WHERE player_id = $1 AND kind = 'lair' AND winner = side LIMIT 1",
    [playerId],
  );
  if (beaten.rows.length > 0) return null;

  // The place is drawn anew for every player and period, never at a cemetery or a military object. It is a short walk
  // away, not at the door: two cells off if there is room, else in the next one.
  const seed = seedFromString(`novice:${playerId}:${period}`);
  const here = cellOf(point);
  const order = (cell: CellId) => cellSeed(cell, period, `novice:${playerId}`);
  const cells = nearbyCells(here, 2)
    .filter((cell) => cell !== here)
    .sort((a, b) => cellSteps(here, b) - cellSteps(here, a) || order(a) - order(b));
  for (const cell of cells) {
    const { points } = await placeInCell(pool, cell, { count: 6, seed });
    const spot = points.find((p) => near(p) && distanceMeters(point, p) >= novice.minMeters);
    if (!spot) continue;
    // The cell must be drawn first: a lair looks up the terrain of its place there.
    await getCellObjects(pool, cell, period);
    const lair: WorldObject = {
      id: `${cell}-${period}-n${seed.toString(36)}`,
      cell,
      period,
      kind: novice.kind,
      level: novice.level,
      ...spot,
    };
    await pool.query(
      `INSERT INTO world_objects (id, cell, period, kind, level, location, player_id)
       VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326), $8) ON CONFLICT (id) DO NOTHING`,
      [lair.id, cell, period, lair.kind, lair.level, spot.lng, spot.lat, playerId],
    );
    return lair;
  }
  return null;
}

/**
 * What a player sees: at most N objects, the same set for the whole window so they can plan a route,
 * rebuilt when the window ends or when they have travelled farther than maxDriftMeters.
 */
export async function getNearby(
  pool: Pool,
  playerId: string,
  point: LatLng,
  now = Date.now(),
): Promise<NearbyResponse> {
  const config = loadNearbyConfig();
  const count = config.count;
  const windowIndex = windowOf(now, config.windowHours);
  const period = currentPeriod(now);
  const refreshesAt = new Date((windowIndex + 1) * config.windowHours * 3_600_000).toISOString();

  const view = await readView(pool, playerId);
  const fresh =
    view &&
    view.windowIndex === windowIndex &&
    view.period === period &&
    distanceMeters(cellCenter(view.centerCell), point) <= config.maxDriftMeters;

  let objects: WorldObject[];
  if (fresh) {
    const { rows } = await pool.query<WorldObject>(
      `SELECT id, cell, period, kind, level, ST_Y(location) AS lat, ST_X(location) AS lng
       FROM world_objects WHERE id = ANY($1::text[])`,
      [view.objectIds],
    );
    const cleared = await clearedObjectIds(
      pool,
      rows.map((o) => o.id),
    );
    objects = rows.filter((o) => !cleared.has(o.id));
  } else {
    objects = await nearestObjects(pool, point, period, count);
    await pool.query(
      `INSERT INTO player_views (player_id, window_index, period, center_cell, object_ids, created_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (player_id) DO UPDATE SET window_index = EXCLUDED.window_index, period = EXCLUDED.period,
         center_cell = EXCLUDED.center_cell, object_ids = EXCLUDED.object_ids, created_at = now()`,
      [playerId, windowIndex, period, cellOf(point), objects.map((o) => o.id)],
    );
  }

  // Two of a kind that everybody may see, whatever the window holds: a lair for a newcomer and the beast of the day.
  const [own, beast, taken] = await Promise.all([
    noviceLair(pool, playerId, point, period, objects),
    beastAround(pool, point, period),
    handfulsTaken(pool, playerId, period),
  ]);
  const extra = [own, beast].flatMap((o) => (o ? [o] : []));
  const shown = [...objects.filter((o) => !extra.some((e) => e.id === o.id)).slice(0, count), ...extra];
  const lairs = await lairFaces(pool, shown);
  const views = shown
    .map<NearbyObjectView>((o) => {
      const handful = handfulFor(playerId, o, taken);
      return {
        id: o.id,
        kind: o.kind,
        level: o.level,
        lat: o.lat,
        lng: o.lng,
        distance: Math.round(distanceMeters(point, o)),
        ...lairs.get(o.id),
        ...(handful && { handful }),
      };
    })
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return { refreshesAt, objects: views, handfuls: taken.left };
}
