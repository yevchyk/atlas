import type { LatLng } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Room } from "./edge";
import { type Stops, scaleAt, sizedBy } from "./scale";

/** A seal on the screen and the board that wants to hang on it, pixels: the wax from `head` to `foot`. */
export interface Hanging {
  x: number;
  head: number;
  foot: number;
  wide: number;
  high: number;
}
/** What a name keeps off. Something that matters less weighs less than 1. */
export interface Taken extends Room {
  weight?: number;
}
export interface Spot {
  x: number;
  y: number;
}

const AIR = 3;
/** A name with more than this part of it covered says nothing: the seal does without it. */
const COVERED = 0.14;
/** Of two places that are about as good a name takes the one where it hung before the last step. */
const HABIT = 0.25;

const common = (a: Room, b: Room): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

export const boxOf = ({ x, y }: Spot, wide: number, high: number): Room => ({
  left: x - wide / 2,
  top: y - high / 2,
  right: x + wide / 2,
  bottom: y + high / 2,
});

/**
 * Where the middle of a board goes: under its seal, over it, or beside it, wholly in the room and off all that stands
 * there already. Nothing, when there is no such place.
 */
export function hang(board: Hanging, room: Room, taken: readonly Taken[], before?: Spot): Spot | null {
  const { x, head, foot, wide, high } = board;
  if (x < room.left || x > room.right || foot < room.top || head > room.bottom) return null;
  const reach = wide / 2 + AIR;
  const [under, over, half] = [foot + high / 2, head - high / 2 - 1, (foot - head) / 2];
  /** Heights a name may hang at and how little each is liked. A bubble of goods makes it step a little further. */
  const rows = [
    { y: under, cost: 0 },
    { y: over, cost: 0.3 },
    { y: under + 9, cost: 0.35 },
    { y: over - 9, cost: 0.45 },
    { y: over - 18, cost: 0.6 },
    { y: (head + foot) / 2, cost: 0.6, beside: true },
  ];
  let best: Spot | null = null;
  let least = Number.POSITIVE_INFINITY;
  const weigh = (at: Spot, dislike: number) => {
    const box = boxOf(at, wide, high);
    if (box.left < room.left || box.right > room.right || box.top < room.top || box.bottom > room.bottom) return;
    const covered = taken.reduce((sum, t) => sum + common(box, t) * (t.weight ?? 1), 0) / (wide * high);
    if (covered > COVERED) return;
    const kept = before && Math.hypot(before.x - at.x, before.y - at.y) < 8 ? HABIT : 0;
    const cost = covered * 8 + Math.abs(at.x - x) / wide + dislike - kept;
    if (cost < least) [best, least] = [at, cost];
  };
  for (const { y, cost, beside } of rows) {
    const near = taken.filter((t) => t.top < y + high / 2 && t.bottom > y - high / 2);
    const wanted = beside
      ? [x + half + reach, x - half - reach]
      : [x, ...near.flatMap((t) => [t.left - reach, t.right + reach])];
    for (const at of wanted) {
      const inside = Math.min(Math.max(at, room.left + wide / 2), room.right - wide / 2);
      // Further aside it would hang on somebody else's seal.
      if (Math.abs(inside - x) <= wide / 2 + (beside ? half + 2 * AIR : 0)) weigh({ x: inside, y }, cost);
    }
  }
  return best;
}

/** The end of a long name is on the plate. */
export const short = (name: string): string =>
  name.length <= 24 ? name : `${name.slice(0, 22).replace(/[\s,.«(-]+\S*$/, "")}…`;

/** A sight with words on the map, the one that matters most first. */
export interface NameSign {
  id: string;
  at: LatLng;
  text: string;
  /** A castle says its own name in large letters, the rest what they are. */
  great: boolean;
}

export const NAMES = "names";
const LAYER = NAMES;
const sizes: Stops = [12, 0.5, 15, 0.92, 15.6, 1, 18, 1.2];
const sizeOf = (sign: NameSign) => (sign.great ? 1.2 : 0.95);

/** What hangs on the map now: by the sight, how far from it. */
const hung = new WeakMap<MapLibreMap, { said: string; at: Map<string, Spot> }>();

/**
 * Hangs the names so that each can be read. `sealOf` tells how the wax of a sight stands over its place, `boardOf` how
 * large its board is. Gives back where on the ground the names lie.
 */
export function layNames(
  map: MapLibreMap,
  signs: readonly NameSign[],
  room: Room,
  taken: readonly (Taken & { id?: string })[],
  waxOf: (id: string) => { head: number; foot: number },
  boardOf: (text: string) => { wide: number; high: number },
): LatLng[] {
  const k = scaleAt(sizes, map.getZoom());
  const old = hung.get(map);
  const placed: Array<Taken & { id?: string }> = [...taken];
  const at = new Map<string, Spot>();
  const ground: LatLng[] = [];
  const features = signs.flatMap((sign) => {
    const foot = map.project([sign.at.lng, sign.at.lat]);
    const size = k * sizeOf(sign);
    const board = boardOf(sign.text);
    const [wide, high] = [board.wide * size, board.high * size];
    const wax = waxOf(sign.id);
    const was = old?.at.get(sign.id);
    const spot = hang(
      { x: foot.x, head: foot.y - wax.head, foot: foot.y - wax.foot, wide, high },
      room,
      placed.filter((t) => t.id !== sign.id),
      was && { x: foot.x + was.x, y: foot.y + was.y },
    );
    if (!spot) return [];
    const off = { x: Math.round(spot.x - foot.x), y: Math.round(spot.y - foot.y) };
    at.set(sign.id, off);
    placed.push(boxOf(spot, wide, high));
    // Both ends and the middle: a long board may only reach with one end where other words would go.
    for (const x of [spot.x - wide / 2, spot.x, spot.x + wide / 2]) {
      const { lat, lng } = map.unproject([x, spot.y]);
      ground.push({ lat, lng });
    }
    return {
      type: "Feature" as const,
      properties: {
        id: sign.id,
        icon: `board|${sign.text}`,
        size: sizeOf(sign),
        // The map counts the offset in sizes of the picture.
        off: [off.x / size, off.y / size],
      },
      geometry: { type: "Point" as const, coordinates: [sign.at.lng, sign.at.lat] },
    };
  });
  const said = JSON.stringify(features);
  if (said === old?.said) return ground;
  hung.set(map, { said, at });
  const data = { type: "FeatureCollection" as const, features };
  const source = map.getSource(LAYER) as GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return ground;
  }
  map.addSource(LAYER, { type: "geojson", data });
  map.addLayer({
    id: LAYER,
    type: "symbol",
    source: LAYER,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": sizedBy(sizes),
      "icon-offset": ["get", "off"],
      "icon-allow-overlap": true,
      // Names of streets and little seals make room for it.
      "icon-ignore-placement": false,
    },
  });
  return ground;
}
