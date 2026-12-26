import { fortLimits, type LatLng, type LngLat, metresPerDegree } from "@atlas/shared";
import { loadFieldContent } from "../field/content";

/** The yard of a castle on the map of the city. */

/** How wide it is at a level of its building, metres. */
export function yardMetres(level: number): number {
  const { fort } = loadFieldContent();
  return (fortLimits(fort, level).yard * fort.step) / 100;
}

/** Its corners. Until the keep is known to stand somewhere, it lies around the public point, along the parallels. */
export function yardCorners(metres: number, middle: LatLng & { turn?: number }): LngLat[] {
  const per = metresPerDegree(middle.lat);
  const turn = ((middle.turn ?? 0) * Math.PI) / 180;
  const half = metres / 2;
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([x = 0, y = 0]): LngLat => {
    const [east, south] = [x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn)];
    return [middle.lng + east / per.lng, middle.lat - south / per.lat];
  });
}
