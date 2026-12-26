import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findRulesSchema } from "../world/finds";
import { arrange, commonOf, decorRulesSchema, isEarned, type Merits, progressOf } from "./decor";

const read = (path: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), "utf8"));
const rules = decorRulesSchema.parse(read("content/castle/decor.json"));
const nobody: Merits = { beasts: {}, nights: 0, sieges: 0, stamps: 0, guests: 0, shelves: {} };

describe("content/castle/decor.json", () => {
  it("asks only for beasts and shelves the game has, and for every shelf once", () => {
    const { shelves } = findRulesSchema.parse(read("content/world/finds.json"));
    const beasts = (read("content/battle/troops.json") as Array<{ id: string }>).map((t) => t.id);
    const asked = rules.things.flatMap((t) => ("shelf" in t.for ? [t.for.shelf] : []));
    expect(asked.sort()).toEqual(shelves.map((s) => s.id).sort());
    for (const t of rules.things) if ("beast" in t.for) expect(beasts).toContain(t.for.beast);
  });

  it("has something for a new castle and more things than places", () => {
    const first = commonOf(rules, [], nobody, "06-01");
    expect(Object.values(first.things).filter(isEarned)).toHaveLength(1);
    expect(rules.things.length).toBeGreaterThan(rules.places);
  });
});

describe("the common", () => {
  it("counts what has been done, and no more than what is asked", () => {
    const deeds: Merits = {
      beasts: { wolf: 3 },
      nights: 4,
      sieges: 0,
      stamps: 12,
      guests: 1,
      shelves: { home: { have: 2, of: 4 } },
    };
    expect(progressOf({ beast: "wolf", won: 1 }, deeds, "06-01")).toEqual({ have: 1, of: 1 });
    expect(progressOf({ beast: "bear", won: 2 }, deeds, "06-01")).toEqual({ have: 0, of: 2 });
    expect(progressOf({ nights: 5 }, deeds, "06-01")).toEqual({ have: 4, of: 5 });
    expect(progressOf({ sieges: 1 }, deeds, "06-01")).toEqual({ have: 0, of: 1 });
    expect(progressOf({ stamps: 10 }, deeds, "06-01")).toEqual({ have: 10, of: 10 });
    expect(progressOf({ guests: 2 }, deeds, "06-01")).toEqual({ have: 1, of: 2 });
    expect(progressOf({ shelf: "home" }, deeds, "06-01")).toEqual({ have: 2, of: 4 });
    expect(isEarned(progressOf({ shelf: "ground" }, deeds, "06-01"))).toBe(false);
  });

  it("keeps a thing of a season on its place, and shows it only in its days", () => {
    const winter = { from: "12-20", to: "01-10" };
    const on = (day: string) => isEarned(progressOf(winter, nobody, day));
    expect(["12-19", "12-20", "12-31", "01-01", "01-10", "01-11", "07-01"].map(on)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(isEarned(progressOf({ from: "06-20", to: "07-07" }, nobody, "06-21"))).toBe(true);
    const stored = [null, "star"];
    expect(commonOf(rules, stored, nobody, "12-25").places[1]).toBe("star");
    expect(commonOf(rules, stored, nobody, "03-01").places[1]).toBeNull();
  });

  it("shows neither what is not earned nor what the game has forgotten", () => {
    const { places } = commonOf(rules, ["cannon", "hives", "samovar"], nobody, "06-01");
    expect(places).toEqual([null, "hives", null, null, null, null]);
  });

  it("moves a thing, takes it away, and sends back what stood on its place", () => {
    const one = arrange([], 3, "hives", 1);
    expect(one).toEqual([null, "hives", null]);
    expect(arrange(one, 3, "hives", 2)).toEqual([null, null, "hives"]);
    expect(arrange(one, 3, "skull", 1)).toEqual([null, "skull", null]);
    expect(arrange(one, 3, "hives", null)).toEqual([null, null, null]);
  });
});
