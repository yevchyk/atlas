import { describe, expect, it } from "vitest";
import { layPlates, type Plate } from "./plates";

const field = { right: 390, top: 62, low: 700 };
const plate = (id: string, more: Partial<Plate>): Plate => ({
  id,
  x: 200,
  y: 300,
  w: 120,
  h: 34,
  weight: 1,
  small: false,
  moves: false,
  sign: true,
  ...more,
});

describe("plates over the town", () => {
  it("lets the urgent one keep its place and shrinks the other to a sign beside it", () => {
    const spots = layPlates([plate("hammer", { x: 285 }), plate("gold", { weight: 9 })], field);
    expect(spots.get("gold")).toEqual({ x: 200, y: 300, mini: false });
    expect(spots.get("hammer")).toMatchObject({ x: 285, mini: true });
  });

  it("never lays a sign on a plate: without room it waits", () => {
    const spots = layPlates([plate("hammer", { x: 205 }), plate("gold", { weight: 9 })], field);
    expect(spots.has("hammer")).toBe(false);
  });

  it("moves names apart, for a name without words says nothing", () => {
    const names = ["a", "b", "c"].map((id, i) =>
      plate(id, { x: 200 + i * 8, moves: true, sign: false, weight: 9 - i }),
    );
    const at = [...layPlates(names, field).values()].map((s) => s.y).sort((a, b) => a - b);
    expect(at).toHaveLength(3);
    for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThan(34);
  });

  it("steps aside from what the player has put on the green, unless there is nowhere to go", () => {
    const swing = [{ x: 210, y: 272 }];
    const at = (moves: boolean) => layPlates([plate("yard", { moves })], field, swing).get("yard")?.y ?? 0;
    expect(at(false)).toBe(300);
    expect(at(true) < 272 || at(true) - 34 > 272 + 34).toBe(true);
    const everywhere = Array.from({ length: 30 }, (_, i) => ({ x: 200, y: 62 + i * 20 }));
    expect(layPlates([plate("yard", { moves: true })], field, everywhere).get("yard")?.y).toBe(300);
  });

  it("keeps everything between the purse and the keys and inside the picture", () => {
    const spots = layPlates([plate("left", { x: -40, y: 20 }), plate("right", { x: 460, y: 640 })], field);
    expect(spots.get("left")).toEqual({ x: 66, y: 100, mini: false });
    expect(spots.get("right")).toEqual({ x: 324, y: 640, mini: false });
  });

  it("wants more room before a plate that has shrunk opens again", () => {
    const close = { x: 200 + 120 + 8 };
    const gold = plate("gold", { weight: 9 });
    expect(layPlates([gold, plate("hammer", close)], field).get("hammer")?.mini).toBe(false);
    expect(layPlates([gold, plate("hammer", { ...close, small: true })], field).get("hammer")?.mini).toBe(true);
  });
});
