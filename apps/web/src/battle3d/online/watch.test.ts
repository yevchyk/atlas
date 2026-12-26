import { describe, expect, it } from "vitest";
import { holdsFor, watchSays } from "./watch";

describe("watchSays", () => {
  const tones = [0, 1, 2, 3, 4, 5].map((held) => watchSays({ held, tries: 5 }).tone);

  it("is sure only of nights that were always held, and asks for help when they almost never were", () => {
    expect(tones).toEqual(["bad", "bad", "even", "even", "even", "good"]);
  });

  it("does not break when nothing was rehearsed", () => {
    expect(watchSays({ held: 0, tries: 0 }).tone).toBe("bad");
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
