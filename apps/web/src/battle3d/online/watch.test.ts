import { describe, expect, it } from "vitest";
import { holdsFor, watchKnows, watchSays } from "./watch";

describe("watchSays", () => {
  const tones = [0, 1, 2, 3, 4, 5].map((held) => watchSays({ held, tries: 5 }).tone);

  it("is sure only of nights that were always held, and asks for help when they almost never were", () => {
    expect(tones).toEqual(["bad", "bad", "even", "even", "even", "good"]);
  });

  it("does not break when nothing was rehearsed", () => {
    expect(watchSays({ held: 0, tries: 0 }).tone).toBe("bad");
  });

  it("says how he knows it", () => {
    expect([5, 3, 1, 0].map((held) => watchKnows({ held, tries: 5 })?.replaceAll("\u00a0", " "))).toEqual([
      "Перебрав цю ніч у голові 5 разів: щоразу замок стояв.",
      "Перебрав цю ніч у голові 5 разів: замок стояв 3 рази.",
      "Перебрав цю ніч у голові 5 разів: замок стояв 1 раз.",
      "Перебрав цю ніч у голові 5 разів: замок не встояв жодного.",
    ]);
    expect(watchKnows({ held: 0, tries: 0 })).toBeNull();
  });

  it("counts the nights in words", () => {
    expect([1, 2, 5, 7, 9].map((n) => holdsFor(n, 7))).toEqual([
      "вистоїмо цю ніч",
      "вистоїмо 2 ночі з 7",
      "вистоїмо 5 ночей з 7",
      "вистоїмо тиждень",
      "вистоїмо тиждень",
    ]);
  });
});
