import { describe, expect, it } from "vitest";
import { type Flat, raise, sow, within } from "./houses";

const box = (w: number, h: number, x = 0, y = 0): Flat[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

describe("houses of the home map", () => {
  it("puts one roof on a small house, within its outline", () => {
    const { lots } = raise(box(12, 8, 30, 40), 6);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ x: 36, y: 44 });
    expect(lots[0]?.a).toBeCloseTo(6);
    expect(lots[0]?.b).toBeCloseTo(4);
  });

  it("splits a long house into a row and a big block into rows around a yard", () => {
    const row = raise(box(60, 12), 12).lots;
    expect(row.length).toBeGreaterThan(3);
    expect(row.reduce((sum, l) => sum + l.a * 2, 0)).toBeCloseTo(60);
    const block = box(80, 60);
    const yard = raise(block, 15).lots;
    expect(yard.length).toBeGreaterThan(15);
    for (const l of yard) expect(within(block, [l.x, l.y])).toBe(true);
    expect(yard.some((l) => Math.hypot(l.x - 40, l.y - 30) < 15)).toBe(false);
  });

  it("gives the same place the same houses, brings towers down and skips crumbs", () => {
    expect(raise(box(30, 10, 5, 5), 9)).toEqual(raise(box(30, 10, 5, 5), 9));
    for (const l of raise(box(14, 12), 90).lots) expect(l.wall).toBeLessThanOrEqual(13);
    expect(raise(box(3, 3), 3).lots).toEqual([]);
    expect(raise([], 3).lots).toEqual([]);
  });

  it("sows trees only inside, no more than asked", () => {
    const wood = box(200, 100, -40, -20);
    const trees = sow(wood, 10, 1000);
    expect(trees.length).toBeGreaterThan(100);
    for (const t of trees) expect(within(wood, t)).toBe(true);
    expect(sow(wood, 10, 12)).toHaveLength(12);
  });
});
