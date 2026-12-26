import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { troopDwellingListSchema } from "../content/dwellings";
import { cellOf } from "../geo/cells";
import { distanceMeters, offsetMeters } from "../geo/geo";
import { atWonder, regionOf, type Wonder, wonderGift, wonderRulesSchema } from "./wonders";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/${path}`, import.meta.url), "utf8"));
const rules = wonderRulesSchema.parse(read("world/wonders.json"));
const dwellings = troopDwellingListSchema.parse(read("battle/dwellings.json"));
const wonder = (id: string) => rules.wonders.find((w) => w.id === id) as Wonder;

/** Regions where there is fighting, that are occupied or often under fire: nobody is asked to travel there. */
const NOT_NOW = [
  "crimea",
  "luhansk",
  "donetsk",
  "zaporizhzhia",
  "kherson",
  "mykolaiv",
  "odesa",
  "dnipro",
  "kharkiv",
  "sumy",
  "chernihiv",
];

describe("places of power", () => {
  it("are in every region: twenty-four, Crimea among them, and Kyiv with its own", () => {
    expect(rules.regions).toHaveLength(25);
    expect(new Set(rules.wonders.map((w) => w.region)).size).toBe(25);
  });

  it("call nobody to where it is dangerous", () => {
    for (const w of rules.wonders) expect([w.id, w.at === undefined]).toEqual([w.id, NOT_NOW.includes(w.region)]);
  });

  it("lie in the region they are said to be in", () => {
    for (const { id, at, region } of rules.wonders) {
      if (at) expect([id, regionOf({ lat: at[0], lng: at[1] }, rules)]).toEqual([id, region]);
    }
  });

  it("give houses there are, each of them two different ones", () => {
    for (const w of rules.wonders) {
      expect(new Set(w.dwellings).size).toBe(2);
      for (const id of w.dwellings) expect(dwellings.some((d) => d.id === id)).toBe(true);
    }
  });

  it("know which region a castle stands in", () => {
    expect(regionOf({ lat: 48.6208, lng: 22.2879 }, rules)).toBe("zakarpattia");
    expect(regionOf({ lat: 50.4501, lng: 30.5234 }, rules)).toBe("kyiv");
    expect(regionOf({ lat: 49.9935, lng: 36.2304 }, rules)).toBe("kharkiv");
  });

  it("give the first house the player has not got, and nothing to whoever has all", () => {
    const w = wonder("palanok");
    const [first, second] = w.dwellings as [string, string];
    expect(wonderGift(w, new Set(), dwellings)).toBe(first);
    expect(wonderGift(w, new Set([first]), dwellings)).toBe(second);
    expect(wonderGift(w, new Set([first, second]), dwellings)).toBeNull();
  });

  it("are open to whoever has come, and to nobody from the next street", () => {
    const [lat, lng] = wonder("palanok").at as [number, number];
    const at = { lat, lng };
    for (const bearing of [0, 90, 200]) {
      expect(atWonder(cellOf(offsetMeters(at, rules.metres * 0.9, bearing)), at, rules.metres)).toBe(true);
      const far = offsetMeters(at, 1500, bearing);
      expect(distanceMeters(far, at)).toBeGreaterThan(1400);
      expect(atWonder(cellOf(far), at, rules.metres)).toBe(false);
    }
  });
});
