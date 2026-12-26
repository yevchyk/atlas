import { describe, expect, it } from "vitest";
import { boxOf, type Hanging, hang, short } from "./names";
import { scaleAt } from "./scale";

const room = { left: 6, top: 6, right: 384, bottom: 600 };
/** A seal 40 pixels high with a board of 120 by 24. */
const at = (x: number, foot: number): Hanging => ({ x, foot, head: foot - 40, wide: 120, high: 24 });
const none: never[] = [];

describe("names of the sights on the map", () => {
  it("hang under the seal, and wholly on the screen", () => {
    expect(hang(at(200, 300), room, none)).toEqual({ x: 200, y: 312 });
    // By the edge the board moves in, and the seal stays over a part of it.
    expect(hang(at(370, 300), room, none)).toEqual({ x: 324, y: 312 });
    expect(hang(at(20, 300), room, none)).toEqual({ x: 66, y: 312 });
    // At the bottom of the city there is no room under the seal.
    expect(hang(at(200, 590), room, none)?.y).toBeLessThan(550);
    expect(hang(at(500, 300), room, none)).toBeNull();
  });

  it("keep off what stands there already", () => {
    const mill = { left: 150, top: 298, right: 250, bottom: 360 };
    const over = hang(at(200, 300), room, [mill]);
    expect(over?.y).toBeLessThan(260);
    // Half a step aside is closer than the other side of the seal.
    const corner = { left: 250, top: 298, right: 330, bottom: 360 };
    const aside = hang(at(200, 300), room, [corner]);
    expect(aside).toEqual({ x: 187, y: 312 });
    for (const spot of [over, aside]) {
      const box = boxOf(spot ?? { x: 0, y: 0 }, 120, 24);
      expect(box.right <= 250 || box.bottom <= 298).toBe(true);
    }
    // In a crowd the seal does without words.
    expect(hang(at(200, 300), room, [{ left: 60, top: 180, right: 340, bottom: 400 }])).toBeNull();
  });

  it("do not jump to and fro while a walker goes by", () => {
    // Under the seal and over it there is no room: both sides are as good, and the name stays on its own.
    const crowd = [298, 200].map((top) => ({ left: 150, top, right: 250, bottom: top + 62 }));
    expect(hang(at(200, 300), room, crowd, { x: 117, y: 280 })).toEqual({ x: 117, y: 280 });
    expect(hang(at(200, 300), room, crowd, { x: 283, y: 280 })).toEqual({ x: 283, y: 280 });
    // When the way is free again, it comes back under its seal.
    expect(hang(at(200, 300), room, none, { x: 200, y: 247 })).toEqual({ x: 200, y: 312 });
  });

  it("are cut at a word when they are long", () => {
    expect(short("Палац Потоцьких")).toBe("Палац Потоцьких");
    expect(short("Палац культури металургів і гірників")).toBe("Палац культури…");
  });

  it("grow with the map between its stops", () => {
    const stops = [12, 0.4, 14, 0.6, 18, 1];
    expect([10, 12, 13, 14, 16, 18, 20].map((z) => Number(scaleAt(stops, z).toFixed(3)))).toEqual([
      0.4, 0.4, 0.5, 0.6, 0.8, 1, 1,
    ]);
  });
});
