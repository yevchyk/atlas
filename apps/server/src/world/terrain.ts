import {
  type CellMeasurement,
  cellBoundary,
  cellCenter,
  classifyTerrain,
  placeSearch,
  type TerrainConfig,
  type TerrainResult,
} from "@atlas/shared";
import type { Pool } from "../db/pool";
import { type Ground, groundAt } from "./ground";
import { expandDegrees } from "./sql";
import { type LoadedTerrainConfig, loadTerrainConfig } from "./terrain-config";

export interface CellTerrain extends TerrainResult {
  cell: string;
  measurement: CellMeasurement;
}

/** Of a cell and a bit more, metres: what lies there decides what the cell is. */
const CELL_REACH = 400;

function cellWkt(cell: string): string {
  const ring = cellBoundary(cell);
  const points = [...ring, ...ring.slice(0, 1)].map((p) => `${p.lng} ${p.lat}`);
  return `POLYGON((${points.join(", ")}))`;
}

/** Flattens tag rules into parallel arrays for unnest() in SQL. */
function ruleArrays(config: TerrainConfig) {
  const keys: string[] = [];
  const values: string[] = [];
  const classes: string[] = [];
  const ranks: number[] = [];
  config.areaClasses.forEach((areaClass, rank) => {
    for (const match of areaClass.match) {
      for (const value of match.values) {
        keys.push(match.key);
        values.push(value);
        classes.push(areaClass.id);
        ranks.push(rank);
      }
    }
  });
  return { keys, values, classes, ranks };
}

/**
 * Area shares per class, painter-style: each class only counts where no higher-precedence class is
 * (a wood inside a park counts as forest, not twice). Areas are measured in degrees², which is fine
 * for shares inside a 200 m cell.
 */
const coverageSql = (ground: Ground) => `
WITH cell AS (SELECT ST_GeomFromText($1, 4326) AS g),
rules AS (
  SELECT * FROM unnest($2::text[], $3::text[], $4::text[], $5::int[]) AS r(key, value, class, rank)
),
classified AS (
  SELECT DISTINCT ON (a.osm_id) r.class, r.rank, ST_Intersection(a.geom, cell.g) AS g
  FROM ${ground}_areas a
  JOIN cell ON a.geom && cell.g AND ST_Intersects(a.geom, cell.g)
  JOIN rules r ON (r.value = '*' AND a.tags ? r.key) OR a.tags ->> r.key = r.value
  ORDER BY a.osm_id, r.rank
),
by_class AS (
  SELECT class, min(rank) AS rank, ST_UnaryUnion(ST_Collect(ST_CollectionExtract(g, 3))) AS g
  FROM classified GROUP BY class
)
SELECT b.class,
  ST_Area(ST_Difference(b.g, coalesce(
    (SELECT ST_UnaryUnion(ST_Collect(h.g)) FROM by_class h WHERE h.rank < b.rank),
    ST_GeomFromText('POLYGON EMPTY', 4326)
  ))) / ST_Area(cell.g) AS share
FROM by_class b, cell`;

const placesSql = (ground: Ground) => `
SELECT tags ->> 'place' AS place,
  min(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)) AS distance
FROM ${ground}_points
WHERE tags ->> 'place' = ANY($3::text[])
  AND geom && ST_Expand(ST_SetSRID(ST_MakePoint($2, $1), 4326), $5)
  AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $4)
GROUP BY 1`;

const mountainPointsSql = (ground: Ground) => `
WITH rules AS (SELECT * FROM unnest($3::text[], $4::text[]) AS r(key, value))
SELECT count(DISTINCT p.osm_id)::int AS count
FROM ${ground}_points p
JOIN rules r ON (r.value = '*' AND p.tags ? r.key) OR p.tags ->> r.key = r.value
WHERE p.geom && ST_Expand(ST_SetSRID(ST_MakePoint($2, $1), 4326), $6)
  AND ST_DWithin(p.geom::geography, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $5)`;

/** Measures a cell against what is known of the ground. */
export async function measureCell(
  pool: Pool,
  cell: string,
  config: TerrainConfig,
  ground: Ground = "osm",
): Promise<CellMeasurement> {
  const center = cellCenter(cell);
  const rules = ruleArrays(config);
  const places = placeSearch(config);
  const mountainKeys = config.rules.mountains.points.flatMap((m) => m.values.map(() => m.key));
  const mountainValues = config.rules.mountains.points.flatMap((m) => m.values);

  const [coverageRows, placeRows, mountainRows] = await Promise.all([
    pool.query<{ class: string; share: number }>(coverageSql(ground), [
      cellWkt(cell),
      rules.keys,
      rules.values,
      rules.classes,
      rules.ranks,
    ]),
    pool.query<{ place: string; distance: number }>(placesSql(ground), [
      center.lat,
      center.lng,
      places.types,
      places.radiusMeters,
      expandDegrees(center.lat, places.radiusMeters),
    ]),
    pool.query<{ count: number }>(mountainPointsSql(ground), [
      center.lat,
      center.lng,
      mountainKeys,
      mountainValues,
      config.rules.mountains.radiusMeters,
      expandDegrees(center.lat, config.rules.mountains.radiusMeters),
    ]),
  ]);

  const coverage: Record<string, number> = {};
  for (const row of coverageRows.rows) {
    const share = Math.min(1, Math.max(0, Number(row.share)));
    if (share > 0.0005) coverage[row.class] = Math.round(share * 1000) / 1000;
  }
  const placeDistances: Record<string, number> = {};
  for (const row of placeRows.rows) placeDistances[row.place] = Math.round(Number(row.distance));

  return { coverage, mountainPoints: mountainRows.rows[0]?.count ?? 0, placeDistances };
}

/**
 * Terrain of a cell: from the cache when the rules have not changed, otherwise measured and stored.
 * Where nothing is known of the ground every cell is the fallback terrain and nothing is cached.
 */
export async function getCellTerrain(
  pool: Pool,
  cell: string,
  terrain: LoadedTerrainConfig = loadTerrainConfig(),
): Promise<CellTerrain> {
  const cached = await pool.query<{
    terrain: string;
    dominant: string | null;
    reason: TerrainResult["reason"];
    measurement: CellMeasurement;
  }>("SELECT terrain, dominant, reason, measurement FROM world_cells WHERE cell = $1 AND rules_hash = $2", [
    cell,
    terrain.hash,
  ]);
  const row = cached.rows[0];
  if (row)
    return { cell, terrain: row.terrain, dominant: row.dominant, reason: row.reason, measurement: row.measurement };

  const { radiusMeters } = placeSearch(terrain.config);
  const ground = await groundAt(pool, cellCenter(cell), Math.max(CELL_REACH, radiusMeters));
  if (!ground) {
    const measurement: CellMeasurement = { coverage: {}, mountainPoints: 0, placeDistances: {} };
    return { cell, ...classifyTerrain(measurement, terrain.config), measurement };
  }

  const measurement = await measureCell(pool, cell, terrain.config, ground);
  const result = classifyTerrain(measurement, terrain.config);
  await pool.query(
    `INSERT INTO world_cells (cell, terrain, dominant, reason, measurement, rules_hash)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (cell) DO UPDATE SET terrain = EXCLUDED.terrain, dominant = EXCLUDED.dominant,
       reason = EXCLUDED.reason, measurement = EXCLUDED.measurement, rules_hash = EXCLUDED.rules_hash,
       classified_at = now()`,
    [cell, result.terrain, result.dominant, result.reason, JSON.stringify(measurement), terrain.hash],
  );
  return { cell, ...result, measurement };
}
