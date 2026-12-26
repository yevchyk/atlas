import { distanceMeters, type LatLng } from "@atlas/shared";

/** So many places are enough to choose from on one screen. */
const SHOWN = 3;
/** Nobody should point at their own door by chance. */
const DOOR_M = 150;

/** What to show of the places the server offers: none at the player's own door while there are others, the nearest first. */
export function shortList(sites: readonly LatLng[], here: LatLng): LatLng[] {
  const away = (s: LatLng) => distanceMeters(here, s);
  const [far, near] = [sites.filter((s) => away(s) >= DOOR_M), sites.filter((s) => away(s) < DOOR_M)];
  return [...far, ...near].slice(0, far.length > 1 ? Math.min(SHOWN, far.length) : 2).sort((a, b) => away(a) - away(b));
}

/** A named line of the map, points as the map has them: longitude first. */
export interface Street {
  name: string;
  line: ReadonlyArray<readonly [number, number]>;
}

interface Named {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Streets with names among the lines of the map. */
export function streetsOf(lines: readonly Named[]): Street[] {
  return lines.flatMap(({ properties: p, geometry }) => {
    const name = text(p["name:uk"]) || text(p.name);
    // A number of a highway is no name of a street.
    if (!/[а-яіїєґ]{3}/i.test(name)) return [];
    if (geometry.type === "LineString") return [{ name, line: geometry.coordinates as Street["line"] }];
    if (geometry.type !== "MultiLineString") return [];
    return (geometry.coordinates as Array<Street["line"]>).map((line) => ({ name, line }));
  });
}

const METRES_PER_DEGREE = 111_320;

/** How far a point is from a line, metres. */
export function fromLine(at: LatLng, line: Street["line"]): number {
  const narrow = Math.cos((at.lat * Math.PI) / 180);
  const flat = line.map(([lng, lat]) => [
    (lng - at.lng) * METRES_PER_DEGREE * narrow,
    (lat - at.lat) * METRES_PER_DEGREE,
  ]) as Array<[number, number]>;
  let best = Number.POSITIVE_INFINITY;
  for (const [i, [x, y]] of flat.entries()) {
    const [px, py] = flat[i - 1] ?? [x, y];
    const [dx, dy] = [x - px, y - py];
    const long = dx * dx + dy * dy;
    const t = long === 0 ? 0 : Math.max(0, Math.min(1, -(px * dx + py * dy) / long));
    best = Math.min(best, Math.hypot(px + dx * t, py + dy * t));
  }
  return best;
}

/** The street a place is on; none when all of them are too far. */
export function streetAt(at: LatLng, streets: readonly Street[], most = 140): string | null {
  let best: { name: string; metres: number } | null = null;
  for (const { name, line } of streets) {
    const metres = fromLine(at, line);
    if (metres <= most && (!best || metres < best.metres)) best = { name, metres };
  }
  return best?.name ?? null;
}
