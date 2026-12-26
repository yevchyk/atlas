import { distanceMeters, type LatLng } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";

type Point = readonly [number, number];
/** A piece of water on the map: its shore, its islands, and the box around it, in degrees. */
export interface Water {
  rings: readonly (readonly Point[])[];
  west: number;
  south: number;
  east: number;
  north: number;
}

interface Shape {
  geometry: { type: string; coordinates?: unknown };
}

/** The water among the shapes of the map. */
export function watersOf(shapes: readonly Shape[]): Water[] {
  return shapes.flatMap(({ geometry: { type, coordinates } }) => {
    const parts = type === "Polygon" ? [coordinates] : type === "MultiPolygon" ? (coordinates as unknown[]) : [];
    return (parts as Point[][][]).flatMap((rings) => {
      const shore = rings[0];
      if (!shore || shore.length < 4) return [];
      const [lngs, lats] = [shore.map((p) => p[0]), shore.map((p) => p[1])];
      return [
        {
          rings,
          west: Math.min(...lngs),
          south: Math.min(...lats),
          east: Math.max(...lngs),
          north: Math.max(...lats),
        },
      ];
    });
  });
}

/** Even and odd: a point on an island is dry. */
function wet(w: Water, lng: number, lat: number): boolean {
  if (lng < w.west || lng > w.east || lat < w.south || lat > w.north) return false;
  let inside = false;
  for (const ring of w.rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [[ax, ay], [bx, by]] = [ring[i] as Point, ring[j] as Point];
      if (ay > lat !== by > lat && lng < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
}

/** So much water in one piece is no brook with a plank over it, metres. */
const WIDE = 30;
const STEP = 6;

/** Whether a river or a lake lies on the straight way: whoever goes there has to look for a bridge. */
export function acrossWater(from: LatLng, to: LatLng, waters: readonly Water[]): boolean {
  if (waters.length === 0) return false;
  const steps = Math.ceil(distanceMeters(from, to) / STEP);
  let swum = 0;
  for (let i = 1; i < steps; i++) {
    const [lat, lng] = [from.lat + ((to.lat - from.lat) * i) / steps, from.lng + ((to.lng - from.lng) * i) / steps];
    swum = waters.some((w) => wet(w, lng, lat)) ? swum + STEP : 0;
    if (swum >= WIDE) return true;
  }
  return false;
}

/** The water in the part of the city the phone has loaded. */
export function readWaters(map: MapLibreMap): Water[] {
  const source = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
  return source ? watersOf(map.querySourceFeatures(source, { sourceLayer: "water" }) as unknown as Shape[]) : [];
}
