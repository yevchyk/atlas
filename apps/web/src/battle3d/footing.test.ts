import { describe, expect, it } from "vitest";
import { Footing, type Ranks, squeeze } from "./footing";

/** A street of eight metres from north to south between two long houses, and a river to the south. */
const west = [
  [-14, -30],
  [-14, 10],
  [-4, 10],
  [-4, -30],
] as const;
const east = [
  [4, -30],
  [4, 10],
  [14, 10],
  [14, -30],
] as const;
const footing = new Footing(100, [west, east], (_, z) => z > 40);

const ranks = (over: Partial<Ranks> = {}): Ranks => ({
  x: 0,
  z: -10,
  angle: 0,
  count: 40,
  columns: 10,
  spacing: 1.5,
  slant: 0,
  ...over,
});

describe("where men can stand", () => {
  it("is anywhere but in houses, along their walls and in water", () => {
    expect(footing.free(0, 0)).toBe(true);
    expect(footing.free(-9, 0)).toBe(false);
    expect(footing.free(-3.9, 0)).toBe(false);
    expect(footing.free(0, 45)).toBe(false);
    // Those who run away leave the field.
    expect(footing.free(-70, 0)).toBe(true);
  });

  it("is the closest free place for a squad whose point is in a wall", () => {
    const [x, z] = footing.near(5, -10);
    expect(footing.free(x, z)).toBe(true);
    expect(Math.hypot(x - 5, z + 10)).toBeLessThan(2.5);
  });
});

describe("ranks between walls", () => {
  it("keep their size in the open", () => {
    const fit = squeeze(footing, ranks({ x: 30, z: 0, columns: 6, count: 24 }));
    expect(fit.front).toBe(1);
    expect(fit.back).toBe(1);
    expect(fit.sides.every((s) => s === 1)).toBe(true);
  });

  it("are as wide as the street", () => {
    const fit = squeeze(footing, ranks());
    expect(fit.sides).toHaveLength(8);
    for (const s of fit.sides) {
      expect(s * 7.5).toBeLessThanOrEqual(4);
      expect(s * 7.5).toBeGreaterThan(2.5);
    }
    // Along the street nothing is in the way.
    expect(fit.front).toBe(1);
  });

  it("are short when a house stands before them", () => {
    const fit = squeeze(footing, ranks({ x: -20, z: -10, angle: Math.PI / 2, count: 60, columns: 3 }));
    expect(fit.front).toBeLessThan(0.5);
    expect(fit.back).toBe(1);
    expect(fit.ahead).toBeLessThan(6);
  });
});
