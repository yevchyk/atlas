import type { NearbyObjectView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { around, goalOf } from "./around";
import { acrossWater, watersOf } from "./water";

const here = { lat: 49.23, lng: 28.47 };
/** Degrees for so many metres to the north and to the east. */
const at = (north: number, east = 0) => ({
  lat: here.lat + north / 111_195,
  lng: here.lng + east / (111_195 * Math.cos((here.lat * Math.PI) / 180)),
});
const box = (south: number, north: number, west = -900, east = 900) =>
  [at(south, west), at(south, east), at(north, east), at(north, west), at(south, west)].map((p) => [p.lng, p.lat]);
const polygon = (...rings: number[][][]) => ({ geometry: { type: "Polygon", coordinates: rings } });

describe("water on the way", () => {
  // A river a hundred metres wide with an island, and a brook.
  const river = watersOf([polygon(box(100, 200), box(110, 190, 300, 500)), polygon(box(-60, -50))]);

  it("a river has another shore, a brook is stepped over, an island is dry", () => {
    expect(acrossWater(here, at(300), river)).toBe(true);
    expect(acrossWater(here, at(80), river)).toBe(false);
    expect(acrossWater(here, at(-200), river)).toBe(false);
    expect(acrossWater(at(150, 320), at(150, 480), river)).toBe(false);
    expect(acrossWater(here, at(300), [])).toBe(false);
  });

  it("reads rivers of many parts and leaves lines alone", () => {
    const parts = { geometry: { type: "MultiPolygon", coordinates: [[box(0, 10)], [box(20, 30)]] } };
    expect(watersOf([parts, { geometry: { type: "LineString", coordinates: [] } }])).toHaveLength(2);
  });

  it("the first lair is one that can be walked to, even when another is closer over the river", () => {
    const lair = (id: string, to: { lat: number; lng: number }) =>
      ({ id, kind: "lair", level: 1, distance: 0, ...to }) as NearbyObjectView;
    const list = around(here, null, [lair("over", at(300)), lair("dry", at(-500))], [], undefined, river);
    expect(list.map((a) => [a.key, a.over])).toEqual([
      ["lair:dry", false],
      ["lair:over", true],
    ]);
    expect(goalOf("lair", list)?.key).toBe("lair:dry");
  });
});
