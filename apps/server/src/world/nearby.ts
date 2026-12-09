import {
  cellCenter,
  cellOf,
  distanceMeters,
  type LatLng,
  type NearbyObjectView,
  type NearbyResponse,
  windowOf,
} from "@atlas/shared";
import type { Pool } from "../db/pool";
import { playerHeroEffects } from "../heroes/service";
import { currentPeriod, getObjectsAround, type WorldObject } from "./generation";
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
      return objects.slice(0, count);
    }
    radius = Math.min(config.maxSearchRadiusMeters, radius * 2);
  }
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
  // Heroes of the Traveller branch see more points (issue H2).
  const count = config.count + Math.floor((await playerHeroEffects(pool, playerId))["view-points"] ?? 0);
  const windowIndex = windowOf(now, config.windowHours);
  const period = currentPeriod(now);
  const refreshesAt = new Date((windowIndex + 1) * config.windowHours * 3_600_000).toISOString();

  const view = await readView(pool, playerId);
  const fresh =
    view &&
    view.windowIndex === windowIndex &&
    view.period === period &&
    // A view made for fewer points (before a hero skill was learned) is made again; a short view of a
    // sparse area (fewer than the base count) is as full as it gets.
    (view.objectIds.length >= count || view.objectIds.length < config.count) &&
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

  const views: NearbyObjectView[] = objects
    .slice(0, count)
    .map((o) => ({
      id: o.id,
      kind: o.kind,
      level: o.level,
      lat: o.lat,
      lng: o.lng,
      distance: Math.round(distanceMeters(point, o)),
    }))
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return { refreshesAt, objects: views };
}
