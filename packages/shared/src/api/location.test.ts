import { describe, expect, it } from "vitest";
import { locationReportSchema, locationSourceSchema } from "./location";

const kyiv = { lat: 50.4501, lng: 30.5234 };

describe("locationSourceSchema", () => {
  it("knows only gps and simulator", () => {
    expect(locationSourceSchema.options).toEqual(["gps", "simulator"]);
    expect(locationSourceSchema.safeParse("teleport").success).toBe(false);
  });
});

describe("locationReportSchema", () => {
  it("accepts a GPS fix with accuracy", () => {
    expect(locationReportSchema.parse({ ...kyiv, accuracy: 12, source: "gps" })).toEqual({
      ...kyiv,
      accuracy: 12,
      source: "gps",
    });
  });

  it("accepts a report without accuracy", () => {
    expect(locationReportSchema.safeParse({ ...kyiv, source: "simulator" }).success).toBe(true);
  });

  it("requires a source", () => {
    expect(locationReportSchema.safeParse({ ...kyiv }).success).toBe(false);
    expect(locationReportSchema.safeParse({ ...kyiv, source: "manual" }).success).toBe(false);
  });

  it("accepts accuracy from 0 to 10 km and nothing outside", () => {
    expect(locationReportSchema.safeParse({ ...kyiv, accuracy: 0, source: "gps" }).success).toBe(true);
    expect(locationReportSchema.safeParse({ ...kyiv, accuracy: 10_000, source: "gps" }).success).toBe(true);
    expect(locationReportSchema.safeParse({ ...kyiv, accuracy: -1, source: "gps" }).success).toBe(false);
    expect(locationReportSchema.safeParse({ ...kyiv, accuracy: 10_001, source: "gps" }).success).toBe(false);
  });

  it("rejects coordinates off the globe or not numbers", () => {
    for (const bad of [
      { lat: 91, lng: 0 },
      { lat: -91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: 0, lng: -181 },
      { lat: "50.45", lng: 30.52 },
      { lat: Number.NaN, lng: 30.52 },
      { lng: 30.52 },
    ]) {
      expect(locationReportSchema.safeParse({ ...bad, source: "gps" }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("drops fields the server does not need, such as a movement track", () => {
    const parsed = locationReportSchema.parse({ ...kyiv, source: "gps", track: [kyiv, kyiv], heading: 90 });
    expect(Object.keys(parsed).sort()).toEqual(["lat", "lng", "source"]);
  });
});
