import type { LatLng } from "@atlas/shared";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { type Pool, withTransaction } from "../db/pool";
import { type TileAddress, type TileSource, tilesAround } from "../field/tiles";

/**
 * Where the game learns what stands on the ground. An imported OpenStreetMap extract (`world:import`) knows the
 * most. Without it the game reads the tiles of the map it shows, once each, into tables of the same shape: rivers,
 * woods, factories, railways, cemeteries and military grounds are all there.
 */
export type Ground = "osm" | "map";

type Tags = Record<string, string>;
export interface GroundFeature {
  table: "areas" | "lines" | "points";
  tags: Tags;
  geometry: unknown;
}

/** From the words of the OpenMapTiles schema back to the tags of OpenStreetMap; null for what the game ignores. */
const readers: Record<string, (p: Tags) => Omit<GroundFeature, "geometry"> | null> = {
  water: (p) =>
    p.class === "swimming_pool" || p.brunnel === "tunnel" ? null : { table: "areas", tags: { natural: "water" } },
  waterway: (p) =>
    (p.class === "river" || p.class === "canal") && p.brunnel !== "tunnel"
      ? { table: "lines", tags: { waterway: p.class } }
      : null,
  landcover: (p) => {
    const tags = covers[p.class ?? ""];
    return tags ? { table: "areas", tags } : null;
  },
  landuse: (p) => {
    const landuse = uses[p.class ?? ""];
    return landuse ? { table: "areas", tags: { landuse } } : null;
  },
  aeroway: (p) =>
    p.class === "aerodrome" || p.class === "helipad" ? { table: "areas", tags: { aeroway: p.class } } : null,
  transportation: (p) => {
    if (p.brunnel === "tunnel") return null;
    if (p.class === "rail") return { table: "lines", tags: { railway: p.subclass ?? "rail" } as Tags };
    if (p.class !== "motorway" && p.class !== "trunk") return null;
    return { table: "lines", tags: { highway: p.class } as Tags };
  },
  poi: (p) => (p.subclass === "monument" ? { table: "points", tags: { historic: "monument" } } : null),
  place: (p) =>
    ["city", "town", "village", "hamlet"].includes(p.class ?? "")
      ? { table: "points", tags: { place: p.class as string } }
      : null,
  mountain_peak: (p) =>
    p.class === "peak" || p.class === "volcano" ? { table: "points", tags: { natural: p.class } } : null,
};
const covers: Record<string, Tags> = {
  wood: { natural: "wood" },
  grass: { landuse: "grass" },
  farmland: { landuse: "farmland" },
  wetland: { natural: "wetland" },
  rock: { natural: "bare_rock" },
  ice: { natural: "glacier" },
};
const uses: Record<string, string> = {
  residential: "residential",
  suburb: "residential",
  quarter: "residential",
  neighbourhood: "residential",
  commercial: "commercial",
  retail: "retail",
  industrial: "industrial",
  garages: "industrial",
  railway: "railway",
  quarry: "quarry",
  cemetery: "cemetery",
  military: "military",
};
/** Of the geometry a table holds. */
const shapes = { areas: 3, lines: 2, points: 1 } as const;

/** What the game needs to know of one tile. */
export function featuresOf({ z, x, y }: TileAddress, data: Uint8Array): GroundFeature[] {
  const { layers } = new VectorTile(new PbfReader(data));
  const found: GroundFeature[] = [];
  for (const [name, read] of Object.entries(readers)) {
    const layer = layers[name];
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer?.feature(i);
      if (!feature) continue;
      const what = read(feature.properties as Tags);
      // A lake has a point for its name too, and an airfield a line for its runway.
      if (what && shapes[what.table] === feature.type) {
        found.push({ ...what, geometry: feature.toGeoJSON(x, y, z).geometry });
      }
    }
  }
  return found;
}

const insertSql = {
  areas: `INSERT INTO map_areas (tags, geom) SELECT tags, g FROM (
    SELECT f.tags, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(f.geometry), 4326)), 3)) AS g
    FROM jsonb_to_recordset($1::jsonb) AS f(tags jsonb, geometry jsonb)) s WHERE NOT ST_IsEmpty(g)`,
  lines: `INSERT INTO map_lines (tags, geom)
    SELECT f.tags, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(f.geometry), 4326))
    FROM jsonb_to_recordset($1::jsonb) AS f(tags jsonb, geometry jsonb)`,
  points: `INSERT INTO map_points (tags, geom)
    SELECT f.tags, (ST_Dump(ST_SetSRID(ST_GeomFromGeoJSON(f.geometry), 4326))).geom
    FROM jsonb_to_recordset($1::jsonb) AS f(tags jsonb, geometry jsonb)`,
};

async function store(pool: Pool, { x, y }: TileAddress, features: readonly GroundFeature[]): Promise<void> {
  await withTransaction(pool, async (client) => {
    // Two servers may read one tile at the same time: the first one to be here keeps it.
    const first = await client.query("INSERT INTO map_tiles (x, y) VALUES ($1, $2) ON CONFLICT DO NOTHING", [x, y]);
    if (first.rowCount === 0) return;
    for (const table of ["areas", "lines", "points"] as const) {
      const rows = features.filter((f) => f.table === table).map(({ tags, geometry }) => ({ tags, geometry }));
      if (rows.length > 0) await client.query(insertSql[table], [JSON.stringify(rows)]);
    }
  });
}

/** After a failure the map service is left alone for a while, and the game goes on without it. */
const REST_MS = 60_000;

interface Reader {
  tiles: TileSource;
  log: (msg: string) => void;
  /** Tiles that are in the tables or on their way there. */
  known: Map<string, Promise<void>>;
  restUntil: number;
}
const readersOf = new WeakMap<Pool, Reader>();

/** From now on this database learns the ground from the tiles of the map wherever nothing has been imported. */
export function learnGround(pool: Pool, tiles: TileSource, log: (msg: string) => void = () => undefined): void {
  readersOf.set(pool, { tiles, log, known: new Map(), restUntil: 0 });
}

async function readTile(pool: Pool, reader: Reader, at: TileAddress): Promise<void> {
  const { rows } = await pool.query("SELECT 1 FROM map_tiles WHERE x = $1 AND y = $2", [at.x, at.y]);
  if (rows.length > 0) return;
  const data = await reader.tiles(at);
  await store(pool, at, data ? featuresOf(at, data) : []);
}

/**
 * Which tables tell about the ground within `reach` metres of a point, or null when nothing is known there: no
 * import and no tiles. The first question about a new place waits for its tiles, the next ones do not.
 */
export async function groundAt(pool: Pool, point: LatLng, reach: number): Promise<Ground | null> {
  const { rows } = await pool.query<{ osm: boolean }>(
    "SELECT to_regclass('public.osm_areas') IS NOT NULL AND to_regclass('public.osm_points') IS NOT NULL AS osm",
  );
  if (rows[0]?.osm) return "osm";
  const reader = readersOf.get(pool);
  if (!reader || reader.restUntil > Date.now()) return null;
  const wanted = tilesAround(point, reach).map((at) => {
    const key = `${at.x}:${at.y}`;
    const known = reader.known.get(key) ?? readTile(pool, reader, at);
    reader.known.set(key, known);
    known.catch(() => reader.known.delete(key));
    return known;
  });
  try {
    await Promise.all(wanted);
    return "map";
  } catch (error) {
    reader.restUntil = Date.now() + REST_MS;
    reader.log(`the ground is not known, the map service does not answer: ${(error as Error).message}`);
    return null;
  }
}
