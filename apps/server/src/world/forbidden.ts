import { type CellId, cellBoundary, cellCenter, type ForbiddenConfig, type LatLng } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { loadForbiddenConfig } from "./forbidden-config";
import { type Ground, groundAt } from "./ground";
import { expandDegrees, tagMatchSql } from "./sql";

/** Of a cell and the widest forbidden zone around it, metres. */
const REACH = 400;

/**
 * Placement never comes closer than this to a forbidden feature: the configured buffer is widened a bit,
 * so points stay outside even where PostGIS approximates curves.
 */
export function placementBuffer(bufferMeters: number): number {
  return bufferMeters * 1.05 + 2;
}

function ruleArrays(config: ForbiddenConfig) {
  const zones: string[] = [];
  const sources: string[] = [];
  const keys: string[] = [];
  const values: string[] = [];
  const buffers: number[] = [];
  for (const zone of config.zones) {
    for (const source of zone.sources) {
      for (const match of zone.match) {
        for (const value of match.values) {
          zones.push(zone.id);
          sources.push(source);
          keys.push(match.key);
          values.push(value);
          buffers.push(zone.bufferMeters);
        }
      }
    }
  }
  const maxBuffer = Math.max(0, ...config.zones.map((z) => z.bufferMeters));
  return { zones, sources, keys, values, buffers, maxBuffer };
}

const rulesCte = `rules AS (
  SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::float8[])
    AS r(zone, source, key, value, buffer)
)`;

/** Features matching a rule near `near` (a geometry expression), as (zone, buffer, geom). */
function featuresSql(ground: Ground, near: string, expandParam: string): string {
  const part = (table: string, source: string) => `
    SELECT r.zone, r.buffer, f.geom FROM ${table} f JOIN rules r ON r.source = '${source}' AND ${tagMatchSql}
    WHERE f.geom && ST_Expand(${near}, ${expandParam})`;
  return `${part(`${ground}_areas`, "area")} UNION ALL ${part(`${ground}_lines`, "line")} UNION ALL ${part(`${ground}_points`, "point")}`;
}

/** Ids of the forbidden zones covering a point (exact, using each zone's own buffer). Empty: the point is fine. */
export async function forbiddenZonesAt(
  pool: Pool,
  point: LatLng,
  config: ForbiddenConfig = loadForbiddenConfig(),
): Promise<string[]> {
  const ground = await groundAt(pool, point, REACH);
  if (!ground) return [];
  const rules = ruleArrays(config);
  const sql = `
    WITH ${rulesCte}, pt AS (SELECT ST_SetSRID(ST_MakePoint($7, $6), 4326) AS g),
    feats AS (${featuresSql(ground, "(SELECT g FROM pt)", "$8")})
    SELECT DISTINCT zone FROM feats, pt
    WHERE ST_DWithin(feats.geom::geography, pt.g::geography, feats.buffer)
    ORDER BY zone`;
  const { rows } = await pool.query<{ zone: string }>(sql, [
    rules.zones,
    rules.sources,
    rules.keys,
    rules.values,
    rules.buffers,
    point.lat,
    point.lng,
    expandDegrees(point.lat, rules.maxBuffer),
  ]);
  return rows.map((row) => row.zone);
}

function cellWkt(cell: CellId): string {
  const ring = cellBoundary(cell);
  return `POLYGON((${[...ring, ...ring.slice(0, 1)].map((p) => `${p.lng} ${p.lat}`).join(", ")}))`;
}

/**
 * Forbidden shapes inside a cell, per zone, already widened by the placement buffer.
 * Features are clipped near the cell before buffering, so a long river costs no more than a short one.
 */
function forbiddenShapesSql(ground: Ground): string {
  return `
    WITH ${rulesCte}, cell AS (SELECT ST_GeomFromText($6, 4326) AS g),
    feats AS (${featuresSql(ground, "(SELECT g FROM cell)", "$7")}),
    clipped AS (
      SELECT zone, buffer, ST_Intersection(feats.geom, ST_Expand(cell.g, $7)) AS geom FROM feats, cell
    ),
    shapes AS (
      SELECT zone, ST_Buffer(geom::geography, buffer * 1.05 + 2)::geometry AS g FROM clipped WHERE NOT ST_IsEmpty(geom)
    ),
    by_zone AS (
      SELECT zone, ST_CollectionExtract(ST_Intersection(ST_UnaryUnion(ST_Collect(shapes.g)), cell.g), 3) AS g
      FROM shapes, cell GROUP BY zone, cell.g
    )`;
}

export interface CellPlacement {
  cell: CellId;
  /** Share of the cell (0..1) where objects may be placed. */
  allowedShare: number;
  /** Deterministic points in the allowed part of the cell: same seed, same points. */
  points: LatLng[];
}

/**
 * Picks up to `count` points inside the allowed part of a cell — the primitive world generation uses
 * so it never puts objects into forbidden zones. Returns no points when the whole cell is forbidden.
 */
export async function placeInCell(
  pool: Pool,
  cell: CellId,
  options: { count: number; seed: number },
  config: ForbiddenConfig = loadForbiddenConfig(),
): Promise<CellPlacement> {
  const seed = Math.max(1, Math.abs(Math.trunc(options.seed)) % 2_147_483_647);
  const count = Math.max(0, Math.trunc(options.count));
  const wkt = cellWkt(cell);

  const ground = await groundAt(pool, cellCenter(cell), REACH);
  if (!ground) {
    if (count === 0) return { cell, allowedShare: 1, points: [] };
    const { rows } = await pool.query<{ lat: number; lng: number }>(
      `SELECT ST_Y(p.geom) AS lat, ST_X(p.geom) AS lng
       FROM ST_Dump(ST_GeneratePoints(ST_GeomFromText($1, 4326), $2, $3)) p ORDER BY p.path`,
      [wkt, count, seed],
    );
    return { cell, allowedShare: 1, points: rows };
  }

  const rules = ruleArrays(config);
  const params = [
    rules.zones,
    rules.sources,
    rules.keys,
    rules.values,
    rules.buffers,
    wkt,
    expandDegrees(cellCenter(cell).lat, placementBuffer(rules.maxBuffer) + 300),
  ];
  const { rows } = await pool.query<{ share: number; points: Array<{ lat: number; lng: number }> | null }>(
    `${forbiddenShapesSql(ground)},
    allowed AS (
      SELECT ST_CollectionExtract(ST_Difference(cell.g, coalesce(
        (SELECT ST_UnaryUnion(ST_Collect(g)) FROM by_zone), ST_GeomFromText('POLYGON EMPTY', 4326)
      )), 3) AS g, ST_Area(cell.g) AS cell_area FROM cell
    )
    SELECT ST_Area(allowed.g) / allowed.cell_area AS share,
      CASE WHEN $8 > 0 AND NOT ST_IsEmpty(allowed.g) AND ST_Area(allowed.g) / allowed.cell_area > 0.001 THEN (
        SELECT json_agg(json_build_object('lat', ST_Y(p.geom), 'lng', ST_X(p.geom)) ORDER BY p.path)
        FROM ST_Dump(ST_GeneratePoints(allowed.g, $8, $9)) p
      ) END AS points
    FROM allowed`,
    [...params, count, seed],
  );
  const row = rows[0];
  return { cell, allowedShare: Math.max(0, Math.min(1, Number(row?.share ?? 0))), points: row?.points ?? [] };
}

export interface ForbiddenShape {
  zone: string;
  /** GeoJSON geometry (multi)polygon inside the cell, widened by the placement buffer. */
  geometry: unknown;
}

/** Forbidden shapes within a cell, for the Lab. */
export async function forbiddenShapes(
  pool: Pool,
  cell: CellId,
  config: ForbiddenConfig = loadForbiddenConfig(),
): Promise<ForbiddenShape[]> {
  const ground = await groundAt(pool, cellCenter(cell), REACH);
  if (!ground) return [];
  const rules = ruleArrays(config);
  const { rows } = await pool.query<{ zone: string; geometry: string }>(
    `${forbiddenShapesSql(ground)}
    SELECT zone, ST_AsGeoJSON(g, 7) AS geometry FROM by_zone WHERE NOT ST_IsEmpty(g) ORDER BY zone`,
    [
      rules.zones,
      rules.sources,
      rules.keys,
      rules.values,
      rules.buffers,
      cellWkt(cell),
      expandDegrees(cellCenter(cell).lat, placementBuffer(rules.maxBuffer) + 300),
    ],
  );
  return rows.map((row) => ({ zone: row.zone, geometry: JSON.parse(row.geometry) }));
}
