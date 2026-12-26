import type { WallsView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { pieceAt, whole } from "../town3d/walls";
import { wallNews } from "./wallNews";

const none: WallsView = { ring: 0, broken: 0, gate: false, towers: 0 };
const half: WallsView = { ring: 50, broken: 0, gate: true, towers: 1 };
const said = (since: WallsView, now: WallsView) => wallNews(since, now, "volnytsia").say;

describe("news of the walls", () => {
  it("the first ones make a castle of the yard, and every nation finds a use for the old fence", () => {
    for (const nation of ["volnytsia", "kniazivstvo", "zona"] as const) {
      expect(wallNews(none, half, nation)).toMatchObject({ say: "Тепер це замок", about: expect.any(String) });
    }
  });
  it("names what matters most of what is new", () => {
    expect(said(half, { ...half, towers: 2 })).toBe("Нова вежа");
    expect(said(half, { ...half, towers: 4, ring: 100 })).toBe("Нові вежі");
    expect(said({ ...half, gate: false }, half)).toBe("Брама стоїть");
    expect(said(half, { ...half, ring: 75 })).toBe("Паркан виріс");
    expect(said(half, { ...half, ring: 100 })).toBe("Кільце замкнуто");
    expect(said({ ...half, broken: 25 }, { ...half, ring: 75 })).toBe("Мури знов цілі");
  });
});

describe("the ring of the yard", () => {
  const ring = (w: WallsView) => Array.from({ length: 22 }, (_, i) => pieceAt(w, i));
  it("is a wicker fence until something is built, and all wall when nothing is said of it", () => {
    expect(new Set(ring(none))).toEqual(new Set(["hurdle"]));
    expect(new Set(ring(whole))).toEqual(new Set(["wall"]));
  });
  it("closes from the gate to both sides", () => {
    const some = ring({ ...none, ring: 20 });
    expect(some.flatMap((piece, i) => (piece === "wall" ? [i] : []))).toEqual([0, 1, 2, 20, 21]);
  });
  it("what a siege has broken lies at the ends of what stands", () => {
    const some = ring({ ...none, ring: 50, broken: 25 });
    expect(some.filter((p) => p === "wall")).toHaveLength(11);
    expect(some.filter((p) => p === "ruin")).toHaveLength(6);
  });
});
