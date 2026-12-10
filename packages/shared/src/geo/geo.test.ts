import { describe, expect, it } from "vitest";
import { distanceMeters, lerpLatLng, offsetMeters, positionAlongRoute } from "./geo";

const kyiv = { lat: 50.4501, lng: 30.5234 };
const lviv = { lat: 49.8397, lng: 24.0297 };

describe("distanceMeters", () => {
  it("is zero for the same point", () => {
    expect(distanceMeters(kyiv, kyiv)).toBe(0);
  });

  it("measures Kyiv–Lviv at about 469 km", () => {
    expect(distanceMeters(kyiv, lviv) / 1000).toBeGreaterThan(465);
    expect(distanceMeters(kyiv, lviv) / 1000).toBeLessThan(473);
  });

  it("is symmetric", () => {
    expect(distanceMeters(kyiv, lviv)).toBeCloseTo(distanceMeters(lviv, kyiv), 6);
  });
});

describe("offsetMeters", () => {
  it("moves the requested distance", () => {
    for (const bearing of [0, 45, 90, 180, 270]) {
      const moved = offsetMeters(kyiv, 250, bearing);
      expect(distanceMeters(kyiv, moved)).toBeCloseTo(250, 3);
    }
  });

  it("goes north when bearing is 0", () => {
    expect(offsetMeters(kyiv, 1000, 0).lat).toBeGreaterThan(kyiv.lat);
  });
});

describe("lerpLatLng", () => {
  it("clamps t to 0..1", () => {
    expect(lerpLatLng(kyiv, lviv, -1)).toEqual(kyiv);
    expect(lerpLatLng(kyiv, lviv, 2)).toEqual(lviv);
  });
});

describe("positionAlongRoute", () => {
  const a = kyiv;
  const b = offsetMeters(kyiv, 1000, 90);
  const c = offsetMeters(b, 1000, 0);
  const route = [a, b, c];

  it("starts at the first point", () => {
    const p = positionAlongRoute(route, 1.4, 0);
    expect(p.position).toEqual(a);
    expect(p.done).toBe(false);
  });

  it("reaches the middle of the second leg after 1.5 km", () => {
    const p = positionAlongRoute(route, 10, 150);
    expect(p.traveled).toBeCloseTo(1500, 0);
    expect(distanceMeters(p.position, b)).toBeCloseTo(500, -1);
    expect(p.total).toBeCloseTo(2000, -1);
  });

  it("stops at the last point when done", () => {
    const p = positionAlongRoute(route, 10, 10_000);
    expect(p.position).toEqual(c);
    expect(p.done).toBe(true);
  });

  it("handles a single-point route", () => {
    expect(positionAlongRoute([a], 1, 100)).toMatchObject({ position: a, total: 0, done: true });
  });
});
