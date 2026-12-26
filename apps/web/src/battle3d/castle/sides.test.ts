import { describe, expect, it } from "vitest";
import { besiegedFrom, guarded, openSides } from "./sides";

const ways = { north: "water", east: "land", south: "bridge", west: "houses" } as const;

describe("words about the sides of a castle", () => {
  it("tells which sides are open and what closes the others", () => {
    expect(openSides(ways)).toEqual(["east", "south"]);
    expect(guarded(ways)).toBe("Північ закриває вода. Захід закриває забудова.");
    expect(besiegedFrom(ways)).toBe("Облога може прийти з 2 боків. Північ закриває вода. Захід закриває забудова.");
    const one = { ...ways, south: "river" } as const;
    expect(besiegedFrom(one)).toContain("лише з одного боку");
    expect(besiegedFrom({ north: "land", east: "land", south: "land", west: "land" })).toMatch(/усіх боків/);
    expect(besiegedFrom(null)).toMatch(/затісно/);
  });
});
