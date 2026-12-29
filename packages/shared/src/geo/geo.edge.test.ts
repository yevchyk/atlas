import { describe, expect, it } from "vitest";
import { distanceMeters, lerpLatLng, offsetMeters, positionAlongRoute, travelSpeeds } from "./geo";

const kyiv = { lat: 50.4501, lng: 30.5234 };

describe("distanceMeters edge cases", () => {
  it("gives half the Earth's circumference for antipodal points, not NaN", () => {
    const d = distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(Number.isFinite(d)).toBe(true);
    expect(d / 1000).toBeCloseTo(20_015, 0);
  });

  it("measures the short way across the antimeridian", () => {
    const d = distanceMeters({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 });
    expect(d / 1000).toBeCloseTo(22.2, 1);
  });

  it("measures pole to pole as half the circumference", () => {
    const d = distanceMeters({ lat: 90, lng: 0 }, { lat: -90, lng: 0 });
    expect(d / 1000).toBeCloseTo(20_015, 0);
  });
});

describe("offsetMeters edge cases", () => {
  it("returns the origin for zero meters", () => {
    const p = offsetMeters(kyiv, 0, 123);
    expect(p.lat).toBeCloseTo(kyiv.lat, 9);
    expect(p.lng).toBeCloseTo(kyiv.lng, 9);
  });

  it("treats bearing 360 as north", () => {
    const a = offsetMeters(kyiv, 500, 0);
    const b = offsetMeters(kyiv, 500, 360);
    expect(b.lat).toBeCloseTo(a.lat, 9);
    expect(b.lng).toBeCloseTo(a.lng, 9);
  });

  it("goes east at 90 and west at 270 without changing latitude much", () => {
    expect(offsetMeters(kyiv, 1000, 90).lng).toBeGreaterThan(kyiv.lng);
    expect(offsetMeters(kyiv, 1000, 270).lng).toBeLessThan(kyiv.lng);
    expect(offsetMeters(kyiv, 1000, 90).lat).toBeCloseTo(kyiv.lat, 3);
  });

  it("wraps longitude into -180..180 when crossing the antimeridian", () => {
    const origin = { lat: 0, lng: 179.999 };
    const p = offsetMeters(origin, 1000, 90);
    expect(p.lng).toBeLessThan(0);
    expect(p.lng).toBeGreaterThanOrEqual(-180);
    expect(distanceMeters(origin, p)).toBeCloseTo(1000, 3);
  });

  it("wraps going west across the antimeridian too", () => {
    const p = offsetMeters({ lat: 0, lng: -179.999 }, 1000, 270);
    expect(p.lng).toBeGreaterThan(0);
    expect(p.lng).toBeLessThanOrEqual(180);
  });
});

describe("lerpLatLng", () => {
  const b = { lat: 52, lng: 32 };

  it("returns the endpoints at t = 0 and t = 1", () => {
    expect(lerpLatLng(kyiv, b, 0)).toEqual(kyiv);
    expect(lerpLatLng(kyiv, b, 1)).toEqual(b);
  });

  it("returns the midpoint at t = 0.5", () => {
    const m = lerpLatLng({ lat: 0, lng: 0 }, { lat: 2, lng: -4 }, 0.5);
    expect(m).toEqual({ lat: 1, lng: -2 });
  });
});

describe("positionAlongRoute edge cases", () => {
  const a = kyiv;
  const b = offsetMeters(a, 1000, 90);
  const c = offsetMeters(b, 1000, 0);

  it("throws on an empty route", () => {
    expect(() => positionAlongRoute([], 1, 1)).toThrow(/at least one point/);
  });

  it("does not move backwards for negative elapsed time", () => {
    const p = positionAlongRoute([a, b], 1.4, -100);
    expect(p.traveled).toBe(0);
    expect(p.position).toEqual(a);
    expect(p.done).toBe(false);
  });

  it("stays put at zero speed", () => {
    const p = positionAlongRoute([a, b], 0, 10_000);
    expect(p.traveled).toBe(0);
    expect(p.position).toEqual(a);
  });

  it("skips zero-length legs from repeated points without producing NaN", () => {
    const route = [a, a, b, b, c];
    const start = positionAlongRoute(route, 10, 0);
    expect(start.position).toEqual(a);
    const mid = positionAlongRoute(route, 10, 50);
    expect(Number.isNaN(mid.position.lat)).toBe(false);
    expect(distanceMeters(mid.position, a)).toBeCloseTo(500, -1);
    const later = positionAlongRoute(route, 10, 150);
    expect(distanceMeters(later.position, b)).toBeCloseTo(500, -1);
  });

  it("is done at once on a route of identical points", () => {
    expect(positionAlongRoute([a, a, a], 1, 0)).toMatchObject({ position: a, traveled: 0, total: 0, done: true });
  });

  it("stands on the vertex, not done, when exactly one leg is covered", () => {
    const leg = distanceMeters(a, b);
    const p = positionAlongRoute([a, b, c], leg, 1);
    expect(p.done).toBe(false);
    expect(p.position.lat).toBeCloseTo(b.lat, 9);
    expect(p.position.lng).toBeCloseTo(b.lng, 9);
  });

  it("is done exactly when the whole length is covered", () => {
    const total = distanceMeters(a, b) + distanceMeters(b, c);
    const p = positionAlongRoute([a, b, c], total, 1);
    expect(p.done).toBe(true);
    expect(p.traveled).toBe(p.total);
  });

  it("only moves forward over time and never past the total", () => {
    let last = -1;
    for (let t = 0; t <= 2000; t += 100) {
      const p = positionAlongRoute([a, b, c], travelSpeeds.walk, t);
      expect(p.traveled).toBeGreaterThanOrEqual(last);
      expect(p.traveled).toBeLessThanOrEqual(p.total);
      last = p.traveled;
    }
  });
});

describe("travelSpeeds", () => {
  it("are positive and ordered walk < run < bike < car", () => {
    const { walk, run, bike, car } = travelSpeeds;
    expect(walk).toBeGreaterThan(0);
    expect(walk).toBeLessThan(run);
    expect(run).toBeLessThan(bike);
    expect(bike).toBeLessThan(car);
  });
});
