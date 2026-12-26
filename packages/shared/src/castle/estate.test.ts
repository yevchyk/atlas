import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignSchema } from "../content/campaign";
import { troopDwellingListSchema } from "../content/dwellings";
import { estateRulesSchema } from "../content/estate";
import { type Troop, troopListSchema } from "../content/field";
import { dwellingStock, newDwelling } from "./dwellings";
import {
  asleep,
  blueprintOffers,
  goldenChance,
  homeOf,
  knowsHouse,
  masterAtDoor,
  morePlaces,
  placesAt,
  wakeDwelling,
} from "./estate";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${path}`, import.meta.url), "utf8"));
const rules = estateRulesSchema.parse(read("battle/estate.json"));
const dwellings = troopDwellingListSchema.parse(read("battle/dwellings.json"));
const troops: Record<string, Troop> = Object.fromEntries(
  troopListSchema.parse(read("battle/troops.json")).map((t) => [t.id, t]),
);
const { lair } = campaignSchema.parse(read("battle/campaign.json"));
const house = (id: string) => {
  const found = dwellings.find((d) => d.id === id);
  if (!found) throw new Error(id);
  return found;
};
const HOUR = 3_600_000;
const start = 1_800_000_000_000;

describe("places for houses", () => {
  it("grow with the town hall up to twenty, and there are some without a castle", () => {
    const levels = (read("buildings.json") as Array<{ id: string; levels: unknown[] }>).find(
      (b) => b.id === rules.building,
    )?.levels.length;
    expect(rules.places).toHaveLength(levels as number);
    expect(rules.places.at(-1)).toBe(20);
    expect(placesAt(rules, 0)).toBe(rules.places[0]);
    expect(placesAt(rules, 99)).toBe(20);
    expect(morePlaces(rules, 0)).toEqual({ level: 2, places: rules.places[1] });
    expect(morePlaces(rules, rules.places.length)).toBeNull();
    expect(morePlaces({ places: [4, 4, 6] }, 1)).toEqual({ level: 3, places: 6 });
  });

  it("are not enough for every house of the game: there is something to choose from", () => {
    expect(dwellings.length).toBeGreaterThan(20);
  });
});

describe("a find that becomes a house", () => {
  it("has a home for every kind that does not go alone; rams are only made for a siege", () => {
    const homeless = Object.values(troops).filter((t) => t.id !== "taran" && !t.lone && !homeOf(t.id, dwellings));
    expect(homeless.map((t) => t.id)).toEqual([]);
  });

  it("asks for a full squad, whatever the number of heads in it", () => {
    const army = { wolf: 5, bear: 99, rats: 3 };
    const offers = blueprintOffers(army, dwellings, new Set(), troops, rules);
    expect(offers.map((o) => o.troop)[0]).toBe("bear");
    for (const o of offers) expect(o.need).toBe((troops[o.troop] as Troop).count * rules.squads);
    expect(offers.find((o) => o.troop === "wolf")).toMatchObject({ dwelling: "wolf-den", from: 1, have: 5 });
  });

  it("is not made of whoever goes alone, nor of those whose house is known", () => {
    expect(blueprintOffers({ zmii: 1, mamai: 1 }, dwellings, new Set(), troops, rules)).toEqual([]);
    expect(blueprintOffers({ wolf: 90 }, dwellings, new Set(["wolf-den"]), troops, rules)).toEqual([]);
  });

  it("is known by the card, or from birth", () => {
    expect(knowsHouse(house("kurin"), "volnytsia", [])).toBe(true);
    expect(knowsHouse(house("kurin"), "zona", [])).toBe(false);
    expect(knowsHouse(house("kurin"), "zona", ["kurin"])).toBe(true);
    expect(knowsHouse(house("wolf-den"), "volnytsia", [])).toBe(false);
  });
});

describe("the archive", () => {
  const den = house("wolf-den");
  it("stops the time of a house: nobody is lost there and nobody comes", () => {
    const built = newDwelling(den, start);
    const before = dwellingStock(den, built, start + HOUR);
    const woken = wakeDwelling(built, start + HOUR, start + 500 * HOUR);
    expect(dwellingStock(den, woken, start + 500 * HOUR)).toEqual(before);
    expect(asleep(before).every((s) => s.ready === 0 && s.next === null)).toBe(true);
  });
});

describe("the master of a house", () => {
  it("waits at the door of a grown house, for whoever has none like them", () => {
    const kurin = house("kurin");
    const from = kurin.master?.from as number;
    expect(masterAtDoor(kurin, from - 1, false)?.ready).toBe(0);
    expect(masterAtDoor(kurin, from, false)).toMatchObject({ troop: "mamai", ready: 1, most: 1 });
    expect(masterAtDoor(kurin, from, true)?.ready).toBe(0);
    expect(masterAtDoor(house("rat-hole"), 3, false)).toBeNull();
  });

  it("goes alone, everywhere", () => {
    for (const { master } of dwellings) if (master) expect(troops[master.troop]?.lone).toBe(true);
  });
});

describe("the golden card", () => {
  it("comes from bosses and from the beast of the day only", () => {
    expect(goldenChance(0, lair, rules)).toBe(0);
    expect(goldenChance(1, lair, rules)).toBe(0);
    expect(goldenChance(lair.levels.length - 1, lair, rules)).toBe(rules.golden.boss);
    expect(goldenChance(lair.levels.length, lair, rules)).toBe(rules.golden.beast);
  });
});
