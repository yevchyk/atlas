import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignSchema, foeAt, forgedFighterSchema, withForged } from "../content/campaign";
import { troopDwellingListSchema, troopWildsSchema } from "../content/dwellings";
import { fieldScenarioSchema, troopListSchema } from "../content/field";
import { cellOf, nearbyCells } from "../geo/cells";
import { addToArmy, comeHome, enemyOfWorth, nextBattle, oneOfEach, takeFromArmy, troopWorth } from "./army";
import { wildBandAt } from "./wilds";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/${path}`, import.meta.url), "utf8")) as unknown;
const troops = Object.fromEntries(troopListSchema.parse(read("battle/troops.json")).map((t) => [t.id, t]));
const dwellings = troopDwellingListSchema.parse(read("battle/dwellings.json"));
const wilds = troopWildsSchema.parse(read("battle/wilds.json"));
const campaign = campaignSchema.parse(read("battle/campaign.json"));
const game = { troops, dwellings, wilds };

describe("the army at home", () => {
  it("adds and takes fighters, never below zero", () => {
    expect(addToArmy({ kozak: 5 }, { kozak: 3, wolf: 2 })).toEqual({ kozak: 8, wolf: 2 });
    expect(takeFromArmy({ kozak: 5, wolf: 2 }, { kozak: 5 })).toEqual({ wolf: 2 });
    expect(takeFromArmy({ kozak: 5 }, { kozak: 6 })).toBeNull();
    expect(takeFromArmy({ kozak: 5 }, { wolf: 1 })).toBeNull();
  });

  it("brings home the living and a share of the fallen", () => {
    expect(comeHome({ kozak: 40, wolf: 10 }, { kozak: 30 }, 50)).toEqual({
      home: { kozak: 35, wolf: 5 },
      lost: { kozak: 5, wolf: 5 },
    });
    expect(comeHome({ kozak: 4 }, { kozak: 9 }, 50).home).toEqual({ kozak: 4 });
  });

  it("has one of those who go alone, and never loses them for good", () => {
    expect(oneOfEach({ mamai: 2, kozak: 80 }, troops)).toEqual({ mamai: 1, kozak: 80 });
    expect(comeHome({ mamai: 1, bear: 1 }, {}, 50, troops)).toEqual({ home: { mamai: 1 }, lost: { bear: 1 } });
  });

  it("gives every nation a starting army of fighters it can get in its own buildings", () => {
    for (const [nation, army] of Object.entries(campaign.starter)) {
      const own = dwellings.filter((d) => d.nation === nation).flatMap((d) => d.fighters.map((f) => f.troop));
      for (const troop of Object.keys(army)) expect(own, `${nation}: ${troop}`).toContain(troop);
    }
  });
});

describe("enemyOfWorth", () => {
  const scenario = fieldScenarioSchema.parse(read("battle/scenarios/basiv-kut-siege.json"));
  const worthOf = (squads: ReturnType<typeof enemyOfWorth>) =>
    squads.reduce((sum, s) => sum + troopWorth(troops[s.troop] as (typeof troops)[string], s.count), 0);

  it("finds an enemy of about the asked strength, at most twelve squads", () => {
    for (const worth of [250, 600, 1200, 2000]) {
      const foe = enemyOfWorth(scenario.attacker.squads, troops, worth);
      expect(foe.length).toBeGreaterThanOrEqual(2);
      expect(foe.length).toBeLessThanOrEqual(12);
      for (const s of foe) expect(s.count).toBeLessThanOrEqual(troops[s.troop]?.count ?? 0);
      expect(worthOf(foe) / worth, `${worth}`).toBeGreaterThan(0.7);
      expect(worthOf(foe) / worth, `${worth}`).toBeLessThan(1.3);
    }
  });

  it("does not put one and the same dragon into an army twice", () => {
    const foe = enemyOfWorth([{ troop: "zmii" }, { troop: "wolf" }], troops, 2400);
    expect(foe.filter((s) => s.troop === "zmii")).toHaveLength(1);
    expect(foe.length).toBeGreaterThan(4);
  });
});

describe("wildBandAt", () => {
  const cells = nearbyCells(cellOf({ lat: 50.62, lng: 26.25 }), 12);
  const now = 1_800_000_000_000;

  it("says the same to everybody during one period, and fills about the asked share of cells", () => {
    const first = cells.map((c) => wildBandAt(c, "forest", now, wilds, campaign.wild));
    const again = cells.map((c) => wildBandAt(c, "forest", now + 60_000, wilds, campaign.wild));
    expect(again).toEqual(first);
    const share = first.filter(Boolean).length / cells.length;
    expect(Math.abs(share * 100 - campaign.wild.chance)).toBeLessThan(10);
    const later = cells.map((c) => wildBandAt(c, "forest", now + 86_400_000, wilds, campaign.wild));
    expect(later).not.toEqual(first);
  });

  it("brings only those who live in such places, as many as the content says", () => {
    for (const c of cells) {
      const band = wildBandAt(c, "water", now, wilds, campaign.wild);
      if (!band) continue;
      const who = wilds.byTerrain.water?.find((w) => w.troop === band.troop);
      expect(who).toBeDefined();
      expect(band.count).toBeGreaterThanOrEqual(who?.joins[0] ?? 0);
      expect(band.count).toBeLessThanOrEqual(who?.joins[1] ?? 0);
      expect(band.until).toBeGreaterThan(now);
    }
  });
});

describe("fighters from the forge", () => {
  const recipe = { ...(read("models/kozak.json") as object), id: "nichnyi", name: "Нічний" };

  it("come to the building and to the places the admin has chosen", () => {
    const inHouse = forgedFighterSchema.parse({
      recipe,
      base: "kozak",
      source: { kind: "building", dwelling: "kurin", perDay: 4 },
    });
    const joined = withForged(game, [inHouse]);
    expect(joined.troops.nichnyi).toMatchObject({ id: "nichnyi", name: "Нічний", hp: troops.kozak?.hp });
    expect(joined.dwellings.find((d) => d.id === "kurin")?.fighters.at(-1)).toEqual({
      troop: "nichnyi",
      share: [0, 0, 0],
      perWeek: [28, 42, 56],
    });
    const outside = forgedFighterSchema.parse({ recipe, base: "kozak", source: { kind: "map", terrain: ["forest"] } });
    expect(withForged(game, [outside]).wilds.byTerrain.forest?.[0]).toMatchObject({ troop: "nichnyi" });
    // The game's own content is not touched.
    expect(game.dwellings.find((d) => d.id === "kurin")?.fighters.some((f) => f.troop === "nichnyi")).toBe(false);
  });

  it("carry only pictures", () => {
    const bad = { recipe, base: "kozak", skin: "data:image/svg+xml;base64,PHN2Zz4=" };
    expect(forgedFighterSchema.safeParse(bad).success).toBe(false);
    expect(forgedFighterSchema.safeParse({ ...bad, skin: "https://example.com/a.png" }).success).toBe(false);
    expect(forgedFighterSchema.safeParse({ ...bad, skin: "data:image/webp;base64,AAAA" }).success).toBe(true);
  });
});

describe("nextBattle", () => {
  const rules = { returnShare: 50, novice: { battles: 3, returnShare: 90, foeShare: [80, 90] } };

  it("forgives the first battles, a little less every time, and counts them down", () => {
    expect(nextBattle(rules, 0)).toEqual({ returnShare: 90, foeShare: 80, novice: 3 });
    expect(nextBattle(rules, 1)).toEqual({ returnShare: 90, foeShare: 90, novice: 2 });
    expect(nextBattle(rules, 2)).toEqual({ returnShare: 90, foeShare: 90, novice: 1 });
  });

  it("does not water down an enemy the player has asked for", () => {
    const novice = nextBattle(rules, 0).foeShare;
    expect(foeAt({ foe: 100 }, novice)).toBe(80);
    expect(foeAt({ foe: 140 }, novice)).toBe(140);
    expect(foeAt({ foe: 140 }, 100)).toBe(140);
  });

  it("is like for everybody else after them", () => {
    expect(nextBattle(rules, 3)).toEqual({ returnShare: 50, foeShare: 100, novice: 0 });
    // An infirmary brings more of them back, but never more than have fallen.
    expect(nextBattle(rules, 3, 20).returnShare).toBe(70);
    expect(nextBattle(rules, 0, 20).returnShare).toBe(100);
    expect(nextBattle(rules, 40).novice).toBe(0);
  });
});
