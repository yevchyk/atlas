import { describe, expect, it } from "vitest";
import { APART, aside } from "./aside";

const me = { x: 200, y: 400 };
/** The middles of the bubble and of the face, as they lie on the screen. */
const between = (mill: { x: number; y: number }, lift: number) =>
  Math.hypot(mill.x + aside(mill, me, lift) - me.x, mill.y - lift - 24 - (me.y - 32));

describe("bubbles of goods beside the player's face", () => {
  it("leaves alone whatever does not touch the face", () => {
    expect(aside({ x: 300, y: 400 }, me, 20)).toBe(0);
    expect(aside({ x: 200, y: 300 }, me, 20)).toBe(0);
  });

  it("goes just far enough to the side it is already on", () => {
    const right = { x: 212, y: 404 };
    const left = { x: 190, y: 398 };
    expect(aside(right, me, 20)).toBeGreaterThan(0);
    expect(aside(left, me, 20)).toBeLessThan(0);
    expect(between(right, 20)).toBeCloseTo(APART);
    expect(between(left, 20)).toBeCloseTo(APART);
  });

  it("finds a side even when the mill is where the player stands", () => {
    expect(between(me, 14)).toBeCloseTo(APART);
  });
});
