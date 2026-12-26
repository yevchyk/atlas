import { randomUUID } from "node:crypto";
import { findZones, openLane, prepareField, walkable } from "@atlas/battle/field";
import {
  clipRing,
  cutField,
  distanceMeters,
  FIELD_SIZE,
  type FieldMap,
  type LatLng,
  type LngLat,
  metresPerDegree,
  type PlaceArea,
} from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { forbiddenZonesAt } from "../world/forbidden";
import { readTiles, type Surroundings, TILE_CREDIT, type TileSource, tilesAround } from "./tiles";

/**
 * A battle field at a real place. The square moves aside when a cemetery or a military ground is in the way,
 * or when there is no room for two armies.
 */

/** Metres to move the field, nearest first. */
const SHIFTS = [0, 90, 170, 260];
const DIRECTIONS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
/** Half a diagonal of the field with some spare room, metres. */
const REACH = 260;
/** No battle comes closer than this to a forbidden ground, centimetres. */
const RESPECT = 2000;
/** Less open ground than this and it is a lake or a factory, not a field, percent. */
const LEAST_WALKABLE = 35;

const moved = ({ lat, lng }: LatLng, east: number, north: number): LatLng => {
  const per = metresPerDegree(lat);
  return { lat: lat + north / per.lat, lng: lng + east / per.lng };
};

/** Turns the field so that most streets run along its sides: straight lines of battle, straight walls. */
function mainTurn(streets: Surroundings["streets"], center: LatLng): number {
  const per = metresPerDegree(center.lat);
  const STEP = 3;
  const weight = new Array<number>(90 / STEP).fill(0);
  for (const { line, width } of streets) {
    if (width === undefined) continue;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1] as LngLat, line[i] as LngLat];
      if (distanceMeters({ lat: a[1], lng: a[0] }, center) > REACH) continue;
      const [x, y] = [(b[0] - a[0]) * per.lng, (a[1] - b[1]) * per.lat];
      const angle = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 90;
      weight[Math.floor(angle / STEP) % weight.length] =
        (weight[Math.floor(angle / STEP) % weight.length] ?? 0) + Math.hypot(x, y);
    }
  }
  const smooth = weight.map((w, i) => w * 2 + (weight.at(i - 1) ?? 0) + (weight[(i + 1) % weight.length] ?? 0));
  const most = Math.max(...smooth);
  if (most === 0) return 0;
  const angle = smooth.indexOf(most) * STEP + STEP / 2;
  // The shorter way round.
  return angle > 45 ? 90 - angle : -angle;
}

/** Where on the earth a field lies: its middle, and how it is turned. */
export interface Geo extends LatLng {
  turn: number;
}

/** A place of the field on the earth. */
export function offField({ x, y }: { x: number; y: number }, geo: Geo, size = FIELD_SIZE): LatLng {
  const per = metresPerDegree(geo.lat);
  const [cos, sin] = [Math.cos((geo.turn * Math.PI) / 180), Math.sin((geo.turn * Math.PI) / 180)];
  const [dx, dy] = [(x - size / 2) / 100, (y - size / 2) / 100];
  return { lat: geo.lat - (dy * cos - dx * sin) / per.lat, lng: geo.lng + (dx * cos + dy * sin) / per.lng };
}

/** A place on the earth in centimetres of the field. */
export function onField({ lat, lng }: LatLng, center: LatLng, turn: number): { x: number; y: number } {
  const per = metresPerDegree(center.lat);
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [x, y] = [(lng - center.lng) * per.lng * 100, (center.lat - lat) * per.lat * 100];
  return {
    x: Math.round(x * cos - y * sin) + FIELD_SIZE / 2,
    y: Math.round(x * sin + y * cos) + FIELD_SIZE / 2,
  };
}

/** True when a shape reaches into the field or its margin. */
function reaches(area: PlaceArea, center: LatLng, turn: number): boolean {
  const ring = (area[0] ?? []).map(([lng, lat]) => {
    const { x, y } = onField({ lat, lng }, center, turn);
    return [x, y] as const;
  });
  return ring.length > 2 && clipRing(ring, FIELD_SIZE, RESPECT).length > 2;
}

/** The street whose line passes nearest. */
function streetAt({ names }: Surroundings, center: LatLng): string | null {
  const per = metresPerDegree(center.lat);
  let best: { name: string; far: number } | null = null;
  for (const { name, line } of names.streets) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1] as LngLat, line[i] as LngLat].map(([lng, lat]) => [
        (lng - center.lng) * per.lng,
        (lat - center.lat) * per.lat,
      ]) as [[number, number], [number, number]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.min(1, Math.max(0, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
      const far = Math.hypot(a[0] + dx * t, a[1] + dy * t);
      if (far < 150 && (!best || far < best.far)) best = { name, far };
    }
  }
  return best?.name ?? null;
}

function townAt({ names }: Surroundings, center: LatLng): string | null {
  const near = names.towns
    .map(({ name, at, rank }) => ({ name, rank, far: distanceMeters({ lat: at[1], lng: at[0] }, center) }))
    .sort((a, b) => Number(a.rank === 4) - Number(b.rank === 4) || a.far - b.far);
  return near[0]?.name ?? null;
}

export interface FieldPlace {
  id: string;
  map: FieldMap;
  /** Where the asked place is on the field, centimetres; outside when the field had to move far aside. */
  spot: { x: number; y: number };
  /** Null for a field that was cut before this was kept. */
  geo: Geo | null;
}

type LineUp = (map: Omit<FieldMap, "zones">, spot: FieldPlace["spot"]) => FieldMap["zones"] | null;

/** Cuts a field at a place, or answers null when no battle can be fought around there. */
export async function cutPlace(
  tiles: TileSource,
  spot: LatLng,
  options: {
    id: string;
    /** Used when no street is near. */
    name: string;
    forbidden?: (point: LatLng) => Promise<boolean>;
    /** Where the armies stand; the field moves on until there is room for them. */
    zones?: LineUp;
    /** So much open ground is wanted between them, percent; the most open field around when there is no such one. */
    lane?: number;
  },
): Promise<Omit<FieldPlace, "id"> | null> {
  const wanted = tilesAround(spot, REACH + Math.max(...SHIFTS));
  const got = await Promise.all(wanted.map(async (at) => ({ at, data: await tiles(at) })));
  const full = got.flatMap(({ at, data }) => (data ? [{ at, data }] : []));
  if (full.length === 0) return null;
  const around = readTiles(full);
  const turn = mainTurn(around.streets, spot);
  const sacred = async (center: LatLng) => {
    if (around.forbidden.some((area) => reaches(area, center, turn))) return true;
    if (!options.forbidden) return false;
    const points = [-110, 0, 110].flatMap((east) => [-110, 0, 110].map((north) => moved(center, east, north)));
    return (await Promise.all(points.map(options.forbidden))).some(Boolean);
  };
  let best: { place: Omit<FieldPlace, "id">; lane: number } | null = null;
  for (const shift of SHIFTS) {
    for (const [east, north] of shift === 0 ? [[0, 0]] : DIRECTIONS) {
      const center = moved(spot, (east ?? 0) * shift, (north ?? 0) * shift);
      if (await sacred(center)) continue;
      const map = cutField(around, {
        id: options.id,
        name: streetAt(around, center) ?? options.name,
        city: townAt(around, center) ?? "Невідома місцина",
        credit: TILE_CREDIT,
        center,
        turn,
      });
      const at = onField(spot, center, turn);
      const zones = options.zones ? options.zones(map, at) : findZones(map);
      if (!zones || walkable(prepareField({ ...map, zones })) < LEAST_WALKABLE) continue;
      const place = { map: { ...map, zones }, spot: at, geo: { ...center, turn } };
      if (!options.lane) return place;
      const lane = openLane(place.map);
      if (lane >= options.lane) return place;
      if (!best || lane > best.lane) best = { place, lane };
    }
  }
  return best?.place ?? null;
}

/** Whether the game keeps away from a point, all but the zones in `beside`. */
export const keptAwayFrom =
  (pool: Pool, beside: readonly string[] = []) =>
  async (point: LatLng): Promise<boolean> =>
    (await forbiddenZonesAt(pool, point)).some((zone) => !beside.includes(zone));

type Asked = {
  key: string;
  name: string;
  zones?: LineUp;
  lane?: number;
  /** Forbidden zones that may lie on this field. */
  beside?: readonly string[];
} & LatLng;

const cutFor = (pool: Pool, tiles: TileSource, place: Asked, id: string) =>
  cutPlace(tiles, place, {
    id: `place-${id}`,
    name: place.name,
    zones: place.zones,
    lane: place.lane,
    forbidden: keptAwayFrom(pool, place.beside),
  });

/**
 * The field of a place on the map. It is cut once and kept: two battles at one lair are fought on the same
 * streets. Null when the map service is silent or no battle can be fought there.
 */
export async function fieldAt(
  pool: Pool,
  tiles: TileSource,
  place: Asked,
  log: (msg: string) => void = () => undefined,
): Promise<FieldPlace | null> {
  const known = await find(pool, "key", place.key);
  if (known) return known.map ? (known as FieldPlace) : null;
  const id = randomUUID();
  let cut: Omit<FieldPlace, "id"> | null;
  try {
    cut = await cutFor(pool, tiles, place, id);
  } catch (error) {
    // The service may answer next time, so nothing is remembered.
    log(`no field at ${place.key}: ${(error as Error).message}`);
    return null;
  }
  await pool.query(
    "INSERT INTO field_places (id, key, map, spot, geo) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (key) DO NOTHING",
    [id, place.key, cut && JSON.stringify(cut.map), cut && JSON.stringify(cut.spot), cut && JSON.stringify(cut.geo)],
  );
  const saved = await find(pool, "key", place.key);
  return saved?.map ? (saved as FieldPlace) : null;
}

/** Fields that could not be found on the earth again: nobody looks for them twice. */
const lost = new Set<string>();

/**
 * Where a field lies that was cut before this was kept: it is cut again, and when it comes out the same, its place is
 * known. The field itself never changes, somebody may have built on it.
 */
export async function geoOf(pool: Pool, tiles: TileSource, place: Asked, field: FieldPlace): Promise<Geo | null> {
  if (field.geo || lost.has(field.id)) return field.geo;
  const again = await cutFor(pool, tiles, place, field.id).catch(() => undefined);
  // The map service is silent: another time.
  if (again === undefined) return null;
  const same =
    again?.spot.x === field.spot.x &&
    again.spot.y === field.spot.y &&
    again.map.streets.length === field.map.streets.length;
  if (!again || !same) {
    lost.add(field.id);
    return null;
  }
  await pool.query("UPDATE field_places SET geo = $2 WHERE id = $1", [field.id, JSON.stringify(again.geo)]);
  return again.geo;
}

type Kept = { id: string; map: FieldMap | null; spot: FieldPlace["spot"] | null; geo: Geo | null };
async function find(db: Pool | PoolClient, by: "id" | "key", value: string): Promise<Kept | undefined> {
  return (await db.query<Kept>(`SELECT id, map, spot, geo FROM field_places WHERE ${by} = $1`, [value])).rows[0];
}

export async function getPlace(db: Pool | PoolClient, id: string): Promise<FieldPlace | null> {
  const kept = await find(db, "id", id);
  return kept?.map ? (kept as FieldPlace) : null;
}
