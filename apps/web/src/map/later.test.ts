import { describe, expect, it } from "vitest";
import { nextMap, whenWords } from "./Later";
import { nextTitle } from "./landmarks";

describe("what comes later", () => {
  const now = new Date(2026, 11, 24, 21, 30).getTime();

  it("draws the map anew within a day", () => {
    expect(nextMap(now)).toBeGreaterThan(now);
    expect(nextMap(now) - now).toBeLessThanOrEqual(24 * 3_600_000);
  });

  it("says today or tomorrow by the clock on the wall", () => {
    expect(whenWords(new Date(2026, 11, 24, 23, 0).getTime(), now)).toBe("сьогодні о 23:00");
    expect(whenWords(new Date(2026, 11, 25, 2, 0).getTime(), now)).toBe("завтра о 02:00");
  });

  it("counts the stamps up to the next name, and stops at the last one", () => {
    expect(nextTitle(0)?.more).toBeGreaterThan(0);
    expect(nextTitle(100_000)).toBeNull();
  });
});
