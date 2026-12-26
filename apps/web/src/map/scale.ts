/** Sizes by zoom, the same for the map and for whoever counts with them: a zoom, a size, the next zoom… */
export type Stops = readonly number[];

/** The picture of a seal, its own pixels: a square with the wax in the middle of it. */
export const SEAL = {
  side: 116,
  /** The pennant of a guard is planted behind the wax and stands above it by so much. */
  pennant: 40,
  /** A stamp of one's own is a little larger than one that waits. */
  wax: { own: 92, near: 86, wait: 76 },
} as const;

/** The size between two stops; before the first and after the last it stays. */
export function scaleAt(stops: Stops, zoom: number): number {
  let k = stops[1] ?? 1;
  for (let i = 0; i + 1 < stops.length; i += 2) {
    const [z0, s0, z1, s1] = stops.slice(i, i + 4) as [number, number, number?, number?];
    if (zoom < z0) break;
    k = z1 === undefined || s1 === undefined ? s0 : s0 + ((s1 - s0) * (Math.min(zoom, z1) - z0)) / (z1 - z0);
  }
  return k;
}

/** The same for a style of the map, times the size of a thing of its own. */
export const sizedBy = (stops: Stops) =>
  ["interpolate", ["linear"], ["zoom"], ...stops.map((n, i) => (i % 2 === 0 ? n : ["*", n, ["get", "size"]]))] as never;
