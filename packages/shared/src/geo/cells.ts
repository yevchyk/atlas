import {
  cellToBoundary,
  cellToLatLng,
  cellToParent,
  getHexagonEdgeLengthAvg,
  getResolution,
  gridDisk,
  gridDistance,
  isValidCell,
  latLngToCell,
} from "h3-js";
import { distanceMeters, type LatLng } from "./geo";

/**
 * The world is split into H3 hexagons. A cell is the unit of world generation, "what's nearby" lookups
 * and density limits. Resolution 9 ≈ 0.1 km², edge ≈ 200 m: one or two city blocks.
 */
export const WORLD_CELL_RESOLUTION = 9;
/** Coarser cells for regional statistics (player density, landmark vote radius). Res 7 ≈ 5 km². */
export const REGION_CELL_RESOLUTION = 7;

export type CellId = string;

export function cellOf(point: LatLng, resolution = WORLD_CELL_RESOLUTION): CellId {
  return latLngToCell(point.lat, point.lng, resolution);
}

/** The coarser cell that contains `cell` (H3 parent at `resolution`). */
export function parentCell(cell: CellId, resolution: number): CellId {
  return cellToParent(cell, resolution);
}

export function cellCenter(cell: CellId): LatLng {
  const [lat, lng] = cellToLatLng(cell);
  return { lat, lng };
}

/** Polygon corners, for drawing a cell on the map. */
export function cellBoundary(cell: CellId): LatLng[] {
  return cellToBoundary(cell).map(([lat, lng]) => ({ lat, lng }));
}

/** The six (or five, near pentagons) cells touching `cell`. */
export function cellNeighbors(cell: CellId): CellId[] {
  return gridDisk(cell, 1).filter((c) => c !== cell);
}

/** The cell itself and every cell at most `steps` away from it. */
export function nearbyCells(cell: CellId, steps: number): CellId[] {
  return gridDisk(cell, steps);
}

/** Number of cell steps between two cells of the same resolution. */
export function cellSteps(a: CellId, b: CellId): number {
  return gridDistance(a, b);
}

/** True for a valid H3 cell id, optionally of a given resolution. */
export function isCell(value: string, resolution?: number): boolean {
  return isValidCell(value) && (resolution === undefined || getResolution(value) === resolution);
}

/**
 * Cells whose center lies within `radiusMeters` of `point`, plus the cell containing the point itself.
 * Sorted by distance from the point, nearest first.
 */
export function cellsWithinRadius(point: LatLng, radiusMeters: number, resolution = WORLD_CELL_RESOLUTION): CellId[] {
  if (radiusMeters < 0) throw new RangeError("radius must be >= 0");
  const origin = cellOf(point, resolution);
  const edge = getHexagonEdgeLengthAvg(resolution, "m");
  // Neighbouring cell centers are about edge * √3 apart; one extra ring covers distortion.
  const rings = Math.ceil(radiusMeters / (edge * Math.sqrt(3))) + 1;
  const withDistance = gridDisk(origin, rings)
    .map((cell) => ({ cell, distance: distanceMeters(point, cellCenter(cell)) }))
    .filter(({ cell, distance }) => cell === origin || distance <= radiusMeters);
  withDistance.sort((a, b) => a.distance - b.distance);
  return withDistance.map(({ cell }) => cell);
}

/** About how far one walks to be so many cells away, for words on a card: to a hundred metres. */
export function walkMeters(steps: number, resolution = WORLD_CELL_RESOLUTION): number {
  // The nearer side of the last cell is enough.
  const way = getHexagonEdgeLengthAvg(resolution, "m") * Math.sqrt(3) * (steps - 0.25);
  return Math.max(1, Math.round(way / 100)) * 100;
}

/** Average edge length of a cell at `resolution`, in meters. */
export function cellEdgeMeters(resolution = WORLD_CELL_RESOLUTION): number {
  return getHexagonEdgeLengthAvg(resolution, "m");
}
