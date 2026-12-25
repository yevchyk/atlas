import { describe, expect, it } from "vitest";
import { Cutaway, hides, type Unit, WHOLE } from "./cutaway";

/** Ten metres by ten, eight high, around the middle of the field; the eye hangs to the south of it. */
const house: Unit = {
  rings: [
    [
      [-5, -5],
      [-5, 5],
      [5, 5],
      [5, -5],
    ],
  ],
  left: 2.2,
  high: 8,
};
const eye = { x: 0, y: 40, z: 40 };

describe("houses in the way of the eye", () => {
  it("hide whoever stands close behind them", () => {
    expect(hides(house, eye, [0, -7, 0.8])).toBe(true);
    // The look from farther away goes over the roof.
    expect(hides(house, eye, [0, -16, 0.8])).toBe(false);
    expect(hides(house, eye, [0, 7, 0.8])).toBe(false);
    expect(hides(house, eye, [9, -7, 0.8])).toBe(false);
  });

  it("hide whoever stands inside, but nobody above the roof", () => {
    expect(hides(house, eye, [2, 1, 0.8])).toBe(true);
    expect(hides(house, eye, [2, 1, 15])).toBe(false);
  });

  it("open one by one and close again when nobody is behind", () => {
    const far: Unit = { ...house, rings: house.rings.map((ring) => ring.map(([x, y]) => [x + 60, y] as const)) };
    const cutaway = new Cutaway([house, far]);
    const levels = cutaway.cuts.value.image.data as unknown as Float32Array;
    cutaway.look(eye, [[[0, -7, 0.8]]]);
    cutaway.update(Number.POSITIVE_INFINITY);
    expect([levels[0], levels[4]]).toEqual([expect.closeTo(2.2), WHOLE]);
    expect(cutaway.open).toBe(1);
    // It waits a little: somebody running past must not make it blink.
    cutaway.look(eye, []);
    cutaway.update(0.1);
    expect(levels[0]).toBeCloseTo(2.2);
    for (let i = 0; i < 80; i++) cutaway.update(0.05);
    expect(cutaway.open).toBe(0);
  });

  it("sink instead of losing the roof when there is nothing to see inside", () => {
    const cutaway = new Cutaway([{ ...house, eave: 6 }]);
    const levels = cutaway.cuts.value.image.data as unknown as Float32Array;
    cutaway.look(eye, [[[0, -7, 0.8]]]);
    cutaway.update(0.1);
    expect(levels[1]).toBeGreaterThan(0.3);
    expect(levels[1]).toBeLessThan(1);
    for (let i = 0; i < 40; i++) cutaway.update(0.05);
    // Never cut, sunk to the end, and the roof of four metres is flatter than it was.
    expect([...levels.slice(0, 3)]).toEqual([WHOLE, 1, 6]);
    expect(levels[3]).toBeLessThan(0.81);
    expect(cutaway.open).toBe(1);
    cutaway.look(eye, []);
    for (let i = 0; i < 80; i++) cutaway.update(0.05);
    expect(cutaway.open).toBe(0);
  });

  it("stay whole for one man of a squad behind a corner", () => {
    const cutaway = new Cutaway([house]);
    cutaway.look(eye, [
      [
        [4, -7, 0.8],
        [9, -7, 0.8],
        [11, -7, 0.8],
      ],
    ]);
    cutaway.update(Number.POSITIVE_INFINITY);
    expect(cutaway.open).toBe(0);
  });

  it("a tower stays whole for a few men behind it and opens for half of a squad", () => {
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const a = (-i / 8) * Math.PI * 2;
      return [Math.cos(a) * 2, Math.sin(a) * 2] as const;
    });
    const tower = new Cutaway([{ ...house, rings: [ring] }]);
    const row = (...at: number[]) => at.map((x) => [x, -4, 0.8] as const);
    tower.look(eye, [row(-6, -4, -1, 0, 1, 4, 6)]);
    tower.update(Number.POSITIVE_INFINITY);
    expect(tower.open).toBe(0);
    tower.look(eye, [row(-1.5, -1, -0.5, 0, 1, 4, 6)]);
    tower.update(Number.POSITIVE_INFINITY);
    expect(tower.open).toBe(1);
  });

  it("open gently, not at once", () => {
    const cutaway = new Cutaway([house]);
    const levels = cutaway.cuts.value.image.data as unknown as Float32Array;
    cutaway.look(eye, [[[0, -7, 0.8]]]);
    cutaway.update(1 / 60);
    expect(levels[0]).toBeGreaterThan(8);
    for (let i = 0; i < 60; i++) cutaway.update(1 / 60);
    expect(levels[0]).toBeCloseTo(2.2);
  });
});
