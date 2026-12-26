import { z } from "zod";
import type { LatLng } from "../geo/geo";

/**
 * Real sights of a city: museums, theatres, monuments. The phone reads them from the map it draws, the server from
 * the same tiles, and both come to the same list.
 */

/** content/world/landmarks.json, as far as it says which points of the map are sights. */
export const sightRulesSchema = z.object({
  kinds: z.array(z.object({ id: z.string().min(1), classes: z.array(z.string().min(1)).min(1) })).min(1),
  strongholds: z.array(z.string().min(2)),
  never: z.array(z.string().min(2)),
});
export type SightRules = z.infer<typeof sightRulesSchema>;

export interface Sight {
  /** The name on the map and the place, to half a street. */
  id: string;
  name: string;
  /** What it is: an id from content/world/landmarks.json. */
  kind: string;
  at: LatLng;
}

/** A point of the layer `poi` of the OpenMapTiles schema, as GeoJSON has it. */
export interface MapPoint {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown };
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Whoever drew the map left many poets half declined: "Тарасу Шевченко". A man's surname in -ко follows his name:
 * "Тарасу Шевченку". A woman's stays as it is.
 */
export const declined = (name: string): string =>
  name.replace(
    /((?:^|\s)(?:\p{Lu}[\p{Ll}'’]*(?:[ую]|[оеє]ві)|Миколі|Іллі|Саві|Кузьмі|Луці)(?:\s\p{Lu}[\p{Ll}'’]*ичу)?\s\p{Lu}[\p{Ll}'’]*к)о$/u,
    "$1у",
  );

/** Sights among the points of the map. A sight on the edge of two tiles comes twice and counts once. */
export function sightsOf(points: readonly MapPoint[], rules: SightRules): Sight[] {
  const kindOf = new Map(rules.kinds.flatMap((k) => k.classes.map((c) => [c, k.id] as const)));
  const found = new Map<string, Sight>();
  for (const { properties: p, geometry } of points) {
    const name = text(p["name:uk"]) || text(p.name);
    const plain = kindOf.get(text(p.subclass)) ?? kindOf.get(text(p.class));
    // The map calls a castle and the cellar of an old house the same: ruins. The name tells them apart.
    const strong = plain === "ruins" && rules.strongholds.some((word) => name.toLowerCase().includes(word));
    const kind = strong ? "castle" : plain;
    if (!kind || name.length < 3 || geometry.type !== "Point") continue;
    if (rules.never.some((word) => name.includes(word))) continue;
    // Signs for tourists in English are no names of the city.
    if (!/[а-яіїєґ]/i.test(name)) continue;
    const [lng, lat] = geometry.coordinates as [number, number];
    // Half a street is enough to tell two sights of one name apart.
    const id = `${name}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
    if (!found.has(id)) found.set(id, { id, name: declined(name), kind, at: { lat, lng } });
  }
  return [...found.values()];
}

/** What the id of a sight says: its name on the map and where it is, to half a street. Null when it is no id. */
export function readSightId(id: string): { name: string; at: LatLng } | null {
  const parts = id.split("|");
  const [lat = Number.NaN, lng = Number.NaN] = parts.slice(-2).map(Number);
  const name = parts.slice(0, -2).join("|");
  return name && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { name, at: { lat, lng } } : null;
}
