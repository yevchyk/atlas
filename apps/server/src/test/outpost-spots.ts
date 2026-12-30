import { type Amounts, cellOf, type LatLng, offsetMeters, productionRates, seedFromString } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { loadOutpostConfig } from "../outposts/config";
import { placeInCell } from "../world/forbidden";
import { objectsWithin } from "../world/generation";
import { loadObjectsConfig } from "../world/objects-config";

/**
 * What an outpost placed from `point` would produce in `period`: the same spot `placeOutpost` picks
 * (seeded by the cell), and the objects around it in that period. Objects are redrawn every period,
 * so on some days a spot has nothing in reach — tests that need production must pick their period.
 */
export async function outpostRatesAt(pool: Pool, point: LatLng, period: number): Promise<Amounts> {
  const cell = cellOf(point);
  const spot = await placeInCell(pool, cell, { count: 1, seed: seedFromString(`outpost:${cell}`) });
  const location = spot.points[0];
  if (!location) return {};
  const { collectRadiusMeters } = loadOutpostConfig();
  const objects = await objectsWithin(pool, location, collectRadiusMeters, period);
  return productionRates(objects, loadObjectsConfig().config);
}

/**
 * The first period from `from` on in which outposts at every one of `points` produce something.
 * Lets outpost tests stop depending on which day they run.
 */
export async function productivePeriod(pool: Pool, points: LatLng[], from: number, tries = 30): Promise<number> {
  for (let period = from; period < from + tries; period++) {
    const rates = await Promise.all(points.map((point) => outpostRatesAt(pool, point, period)));
    if (rates.every((r) => Object.values(r).some((v) => (v ?? 0) > 0))) return period;
  }
  throw new Error(`no period in ${from}..${from + tries - 1} where every outpost spot produces`);
}

/**
 * The first of `candidates` whose outpost produces in every one of `periods`. For tests that run on
 * the real (game) clock and so cannot choose their period.
 */
export async function productiveSpot(pool: Pool, candidates: LatLng[], periods: number[]): Promise<LatLng> {
  for (const point of candidates) {
    const rates = await Promise.all(periods.map((period) => outpostRatesAt(pool, point, period)));
    if (rates.every((r) => Object.values(r).some((v) => (v ?? 0) > 0))) return point;
  }
  throw new Error(`none of ${candidates.length} outpost spots produces in periods ${periods.join(", ")}`);
}

/** `base` and spots around it, `stepMeters` apart, for productiveSpot. */
export function spotsAround(base: LatLng, stepMeters = 700): LatLng[] {
  const spots = [base];
  for (const meters of [stepMeters, 2 * stepMeters]) {
    for (const bearing of [0, 90, 270]) spots.push(offsetMeters(base, meters, bearing));
  }
  return spots;
}
