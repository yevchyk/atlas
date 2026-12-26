import { describe, expect, it } from "vitest";
import type { FortPiece } from "../content/fort";
import { sameWalls, wallsOf } from "./walls";

const fences = (n: number, broken = false): FortPiece[] =>
  Array.from(
    { length: n },
    (_, x) => ({ kind: "fence", x, y: 0, dir: "h", ...(broken ? { broken: true } : {}) }) as FortPiece,
  );

describe("the walls as the yard shows them", () => {
  it("nothing is drawn, nothing stands", () => {
    expect(wallsOf([], 12)).toEqual({ ring: 0, broken: 0, gate: false, towers: 0 });
  });
  it("closes the ring with as many fences as the first town hall allows, and never opens it again", () => {
    expect(wallsOf(fences(6), 12).ring).toBe(50);
    expect(wallsOf(fences(12), 12).ring).toBe(100);
    expect(wallsOf(fences(28), 12).ring).toBe(100);
  });
  it("a tower of any kind is a tower, a moat and a trap are not seen from the yard", () => {
    const pieces = [
      { kind: "gate", x: 1, y: 1, dir: "h" },
      { kind: "archer-tower", x: 2, y: 2 },
      { kind: "cannon", x: 3, y: 2 },
      { kind: "moat", x: 4, y: 2, dir: "h" },
      { kind: "trap", x: 5, y: 2 },
    ] as FortPiece[];
    expect(wallsOf(pieces, 12)).toEqual({ ring: 0, broken: 0, gate: true, towers: 2 });
  });
  it("what a siege has broken lies there until it is mended", () => {
    const seen = wallsOf(
      [...fences(6), ...fences(3, true), { kind: "gate", x: 1, y: 1, dir: "h", broken: true } as FortPiece],
      12,
    );
    expect(seen).toEqual({ ring: 50, broken: 25, gate: false, towers: 0 });
    expect(sameWalls(seen, { ...seen })).toBe(true);
    expect(sameWalls(seen, { ...seen, gate: true })).toBe(false);
  });
});
