import { distanceMeters, offsetMeters } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { fromLine, shortList, streetAt, streetsOf } from "./sites";

const here = { lat: 49.5535, lng: 25.5948 };
const off = (metres: number, bearing: number) => offsetMeters(here, metres, bearing);

describe("places to choose from", () => {
  it("are three, the nearest first, and none at the player's own door", () => {
    const list = shortList([off(700, 0), off(60, 90), off(300, 180), off(500, 270), off(400, 45)], here);
    expect(list.map((s) => Math.round(distanceMeters(here, s) / 10) * 10)).toEqual([300, 500, 700]);
  });

  it("near the door are better than no choice", () => {
    expect(shortList([off(60, 90), off(300, 180)], here)).toHaveLength(2);
    expect(shortList([off(60, 90)], here)).toHaveLength(1);
    expect(shortList([], here)).toEqual([]);
  });
});

describe("the street a place is on", () => {
  const point = (metres: number, bearing: number): [number, number] => {
    const p = off(metres, bearing);
    return [p.lng, p.lat];
  };
  const streets = streetsOf([
    {
      properties: { name: "Руська вулиця", "name:uk": "вулиця Руська" },
      // Passes 40 m to the north, its ends are far.
      geometry: { type: "LineString", coordinates: [point(500, 275), point(41, 0), point(500, 85)] },
    },
    {
      properties: { name: "вулиця Качали" },
      geometry: { type: "MultiLineString", coordinates: [[point(90, 180), point(400, 180)]] },
    },
    { properties: { name: "М-30" }, geometry: { type: "LineString", coordinates: [point(5, 0), point(5, 180)] } },
    { properties: {}, geometry: { type: "LineString", coordinates: [point(5, 0), point(5, 180)] } },
  ]);

  it("is the nearest one with a name, measured to the line and not to its ends", () => {
    expect(streetAt(here, streets)).toBe("вулиця Руська");
    expect(fromLine(here, streets[0]?.line ?? [])).toBeLessThan(45);
    expect(streetAt(off(80, 180), streets)).toBe("вулиця Качали");
  });

  it("is not told when it is a walk away", () => {
    expect(streetAt(off(900, 0), streets)).toBeNull();
    expect(streetAt(here, [])).toBeNull();
  });
});
