import { describe, expect, it } from "vitest";
import { afterBattle, seenBeast } from "./bestiary";

describe("the bestiary", () => {
  it("knows whom the player has met, felled and beaten for the first time", () => {
    const met = seenBeast({}, "wolf");
    expect(met).toEqual({ wolf: { felled: 0, won: 0 } });
    expect(seenBeast(met, "wolf")).toBe(met);

    const lost = afterBattle(met, { wolf: 5, rats: 0 }, false);
    expect(lost).toEqual({ bestiary: { wolf: { felled: 5, won: 0 }, rats: { felled: 0, won: 0 } }, firsts: [] });
    const won = afterBattle(lost.bestiary, { wolf: 30 }, true);
    expect(won.firsts).toEqual(["wolf"]);
    expect(won.bestiary.wolf).toEqual({ felled: 35, won: 1 });
    expect(afterBattle(won.bestiary, { wolf: 30 }, true).firsts).toEqual([]);
  });
});
