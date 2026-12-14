import { describe, expect, it } from "vitest";
import { cellHash, cellPoint, timeOfDayAt } from "./painted-world";

describe("time of day", () => {
  it("follows the local clock", () => {
    expect(timeOfDayAt(12)).toBe("day");
    expect(timeOfDayAt(7)).toBe("day");
    expect(timeOfDayAt(19)).toBe("dusk");
    expect(timeOfDayAt(6)).toBe("dusk");
    expect(timeOfDayAt(23)).toBe("night");
    expect(timeOfDayAt(2)).toBe("night");
  });
});

describe("stamp grid", () => {
  it("puts the same stamp in the same place every time", () => {
    expect(cellPoint(1234, -567, 50)).toEqual(cellPoint(1234, -567, 50));
    expect(cellHash(10, 20, 3)).toBe(cellHash(10, 20, 3));
    expect(cellHash(10, 20, 3)).not.toBe(cellHash(10, 21, 3));
  });
});
