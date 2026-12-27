import { offsetMeters } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { expandDegrees, matchArrays } from "./sql";

// ST_Expand(point, d) pads the point's box by the same `d` degrees on lat and lng, so a
// feature `meters` away is found only if both its lat and lng offsets fit within `d`.
function fitsInBox(center: { lat: number; lng: number }, meters: number, d: number): boolean {
  for (let bearing = 0; bearing < 360; bearing += 5) {
    const p = offsetMeters(center, meters, bearing);
    if (Math.abs(p.lat - center.lat) > d || Math.abs(p.lng - center.lng) > d) return false;
  }
  return true;
}

const latitudes = [0, 15, 30, 46.48, 50.45, 60, 70, 80, 85];
const radii = [0, 1, 50, 300, 500, 1_000, 2_500, 10_000];

describe("expandDegrees", () => {
  it.each(latitudes)("covers every point within the radius at latitude %s", (lat) => {
    for (const meters of radii) {
      const center = { lat, lng: 30.5 };
      expect(fitsInBox(center, meters, expandDegrees(lat, meters)), `${meters} m`).toBe(true);
    }
  });

  it("covers the radius in the southern hemisphere the same way", () => {
    for (const lat of latitudes) {
      expect(expandDegrees(-lat, 1_000)).toBe(expandDegrees(lat, 1_000));
      expect(fitsInBox({ lat: -lat, lng: -58.4 }, 1_000, expandDegrees(-lat, 1_000))).toBe(true);
    }
  });

  it("grows with the radius and towards the poles", () => {
    expect(expandDegrees(50, 1_000)).toBeGreaterThan(expandDegrees(50, 500));
    expect(expandDegrees(60, 500)).toBeGreaterThan(expandDegrees(50, 500));
    expect(expandDegrees(50, 0)).toBeGreaterThan(0);
  });

  it("stays tight enough for the index to help", () => {
    // Longitude span actually needed vs. the box: at most ~1.1× plus the 50 m margin.
    for (const lat of latitudes) {
      for (const meters of radii) {
        const needed = (meters + 50) / (111_320 * Math.cos((lat * Math.PI) / 180));
        expect(expandDegrees(lat, meters)).toBeLessThan(needed * 1.2);
      }
    }
  });

  it("stays finite at the pole", () => {
    expect(Number.isFinite(expandDegrees(90, 500))).toBe(true);
    expect(expandDegrees(90, 500)).toBeGreaterThan(expandDegrees(85, 500));
  });
});

describe("matchArrays", () => {
  it("flattens each key with each of its values, in order", () => {
    expect(
      matchArrays([
        { key: "landuse", values: ["military", "prison"] },
        { key: "aeroway", values: ["*"] },
        { key: "amenity", values: ["prison"] },
      ]),
    ).toEqual({
      keys: ["landuse", "landuse", "aeroway", "amenity"],
      values: ["military", "prison", "*", "prison"],
    });
  });

  it("keeps the two arrays the same length", () => {
    const { keys, values } = matchArrays([
      { key: "a", values: ["1", "2", "3"] },
      { key: "b", values: ["4"] },
    ]);
    expect(keys).toHaveLength(values.length);
  });

  it("gives empty arrays for no matches", () => {
    expect(matchArrays([])).toEqual({ keys: [], values: [] });
  });
});
