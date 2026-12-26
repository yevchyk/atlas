import { describe, expect, it } from "vitest";
import {
  cellBoundary,
  cellCenter,
  cellEdgeMeters,
  cellNeighbors,
  cellOf,
  cellSteps,
  cellsWithinRadius,
  isCell,
  REGION_CELL_RESOLUTION,
  WORLD_CELL_RESOLUTION,
  walkMeters,
} from "./cells";
import { distanceMeters, offsetMeters } from "./geo";

const kyiv = { lat: 50.4501, lng: 30.5234 };
const halych = { lat: 49.1247, lng: 24.7299 };
const zhytomyr = { lat: 50.2547, lng: 28.6587 };

describe("cellOf", () => {
  it("returns a valid cell, stable for the same point", () => {
    const cell = cellOf(kyiv);
    expect(isCell(cell)).toBe(true);
    expect(cellOf(kyiv)).toBe(cell);
  });

  it("puts points a few meters apart in the same cell (usually) and far points in different cells", () => {
    expect(cellOf(kyiv)).not.toBe(cellOf(halych));
    expect(cellOf(halych)).not.toBe(cellOf(zhytomyr));
    const center = cellCenter(cellOf(kyiv));
    expect(cellOf(offsetMeters(center, 10, 45))).toBe(cellOf(center));
  });

  it("uses world cells of roughly city-block size", () => {
    expect(cellEdgeMeters(WORLD_CELL_RESOLUTION)).toBeGreaterThan(150);
    expect(cellEdgeMeters(WORLD_CELL_RESOLUTION)).toBeLessThan(250);
    expect(cellEdgeMeters(REGION_CELL_RESOLUTION)).toBeGreaterThan(1000);
  });
});

describe("cellCenter and cellBoundary", () => {
  it("center lies within one edge length of the original point", () => {
    const center = cellCenter(cellOf(zhytomyr));
    expect(distanceMeters(center, zhytomyr)).toBeLessThan(cellEdgeMeters());
  });

  it("boundary is a hexagon around the center", () => {
    const cell = cellOf(kyiv);
    const corners = cellBoundary(cell);
    expect(corners).toHaveLength(6);
    for (const corner of corners) {
      expect(distanceMeters(corner, cellCenter(cell))).toBeLessThan(cellEdgeMeters() * 1.5);
    }
  });
});

describe("cellNeighbors and cellSteps", () => {
  it("has six neighbours one step away", () => {
    const cell = cellOf(halych);
    const neighbors = cellNeighbors(cell);
    expect(neighbors).toHaveLength(6);
    for (const n of neighbors) expect(cellSteps(cell, n)).toBe(1);
  });

  it("counts steps between nearby cells", () => {
    const a = cellOf(kyiv);
    const b = cellOf(offsetMeters(kyiv, 2000, 90));
    expect(cellSteps(a, b)).toBeGreaterThan(3);
    expect(cellSteps(a, a)).toBe(0);
  });
});

describe("cellsWithinRadius", () => {
  it("always includes the player's own cell first", () => {
    const cells = cellsWithinRadius(kyiv, 0);
    expect(cells).toEqual([cellOf(kyiv)]);
  });

  it("finds more cells for a larger radius, nearest first", () => {
    const small = cellsWithinRadius(kyiv, 300);
    const large = cellsWithinRadius(kyiv, 1500);
    expect(large.length).toBeGreaterThan(small.length);
    expect(large[0]).toBe(cellOf(kyiv));
    const distances = large.map((c) => distanceMeters(kyiv, cellCenter(c)));
    for (let i = 1; i < distances.length; i++) {
      expect(distances[i] as number).toBeGreaterThanOrEqual(distances[i - 1] as number);
    }
  });

  it("only returns cells with centers inside the radius (besides the own cell)", () => {
    const own = cellOf(halych);
    for (const cell of cellsWithinRadius(halych, 800)) {
      if (cell !== own) expect(distanceMeters(halych, cellCenter(cell))).toBeLessThanOrEqual(800);
    }
  });

  it("covers a 1 km circle with roughly the expected number of cells", () => {
    // Area of a 1 km circle ≈ 3.14 km², a world cell ≈ 0.105 km² → about 30 cells.
    const count = cellsWithinRadius(zhytomyr, 1000).length;
    expect(count).toBeGreaterThan(22);
    expect(count).toBeLessThan(40);
  });

  it("rejects a negative radius", () => {
    expect(() => cellsWithinRadius(kyiv, -1)).toThrow(RangeError);
  });
});

describe("walkMeters", () => {
  it("is a round number that really leads so many cells away, whichever way one goes", () => {
    const from = cellCenter(cellOf(kyiv));
    for (const steps of [1, 2, 3]) {
      const walk = walkMeters(steps);
      expect(walk % 100).toBe(0);
      for (let bearing = 0; bearing < 360; bearing += 30) {
        const to = offsetMeters(from, walk, bearing);
        expect(cellSteps(cellOf(from), cellOf(to))).toBeGreaterThanOrEqual(steps);
      }
    }
    expect(walkMeters(2)).toBe(600);
  });
});

describe("isCell", () => {
  it("checks validity and, optionally, the resolution", () => {
    const cell = cellOf({ lat: 50.4501, lng: 30.5234 });
    expect(isCell(cell)).toBe(true);
    expect(isCell(cell, WORLD_CELL_RESOLUTION)).toBe(true);
    expect(isCell(cell, REGION_CELL_RESOLUTION)).toBe(false);
    expect(isCell("not-a-cell")).toBe(false);
  });
});
