import { describe, expect, it } from "vitest";
import { compass, inside, onBorder } from "./edge";

const room = { left: 30, top: 130, right: 360, bottom: 530 };

describe("the sign at the edge of the map", () => {
  it("stands on the border, on the side of what it points to", () => {
    expect(onBorder(room, 0)).toEqual({ x: 195, y: 130 });
    expect(onBorder(room, Math.PI / 2)).toEqual({ x: 360, y: expect.closeTo(330) });
    expect(onBorder(room, Math.PI)).toEqual({ x: expect.closeTo(195), y: 530 });
    const between = onBorder(room, -Math.PI / 4);
    expect(between.x).toBeCloseTo(30);
    expect(between.y).toBeCloseTo(330 - 165);
    for (let i = 0; i < 24; i++) {
      const at = onBorder(room, (i / 24) * Math.PI * 2);
      const rim = Math.min(at.x - room.left, room.right - at.x, at.y - room.top, room.bottom - at.y);
      expect(rim).toBeCloseTo(0);
    }
  });

  it("knows what is in sight", () => {
    expect(inside(room, { x: 200, y: 300 })).toBe(true);
    expect(inside(room, { x: 200, y: 100 })).toBe(false);
    expect(inside(room, { x: 380, y: 300 })).toBe(false);
  });

  it("goes by the compass", () => {
    const here = { lat: 50.6, lng: 26.25 };
    expect(compass(here, { lat: 50.7, lng: 26.25 })).toBeCloseTo(0);
    expect(compass(here, { lat: 50.6, lng: 26.3 })).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(compass(here, { lat: 50.5, lng: 26.25 }))).toBeCloseTo(Math.PI);
    // A degree of longitude is shorter than one of latitude.
    expect(compass(here, { lat: 50.61, lng: 26.26 })).toBeLessThan(Math.PI / 4);
  });
});
