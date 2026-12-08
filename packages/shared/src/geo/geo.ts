import { z } from "zod";

export const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof latLngSchema>;

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point a fraction `t` (0..1) of the way from a to b. Linear in lat/lng: fine for the short legs of a walk. */
export function lerpLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  const k = Math.min(1, Math.max(0, t));
  return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k };
}

/** Destination point from `origin` after `meters` along `bearingDeg` (0 = north, 90 = east). */
export function offsetMeters(origin: LatLng, meters: number, bearingDeg: number): LatLng {
  const d = meters / EARTH_RADIUS_M;
  const brng = toRad(bearingDeg);
  const lat1 = toRad(origin.lat);
  const lng1 = toRad(origin.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lng2 =
    lng1 + Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: toDeg(lat2), lng: ((toDeg(lng2) + 540) % 360) - 180 };
}

export interface RouteProgress {
  position: LatLng;
  /** Meters covered so far. */
  traveled: number;
  /** Total route length in meters. */
  total: number;
  done: boolean;
}

/**
 * Where a traveller is on a polyline route after `elapsedSeconds` at `speedMps`.
 * Used by the dev location simulator to "walk" or "ride" a route.
 */
export function positionAlongRoute(route: LatLng[], speedMps: number, elapsedSeconds: number): RouteProgress {
  const first = route[0];
  if (!first) throw new Error("route needs at least one point");
  const legs: number[] = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1] as LatLng;
    const b = route[i] as LatLng;
    legs.push(distanceMeters(a, b));
  }
  const total = legs.reduce((sum, leg) => sum + leg, 0);
  const traveled = Math.min(total, Math.max(0, speedMps * elapsedSeconds));

  let remaining = traveled;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i] as number;
    if (remaining <= leg) {
      const a = route[i] as LatLng;
      const b = route[i + 1] as LatLng;
      return { position: lerpLatLng(a, b, leg === 0 ? 1 : remaining / leg), traveled, total, done: traveled >= total };
    }
    remaining -= leg;
  }
  return { position: route[route.length - 1] as LatLng, traveled, total, done: true };
}

/** Typical speeds for the simulator, meters per second. */
export const travelSpeeds = {
  walk: 1.4,
  run: 3,
  bike: 5.5,
  car: 14,
} as const;
