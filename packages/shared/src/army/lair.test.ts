import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignSchema } from "../content/campaign";
import { troopWildsSchema } from "../content/dwellings";
import { troopListSchema } from "../content/field";
import { terrainIds } from "../content/schemas";
import { beastLevel, lairArmy, lairLevel, lairLoot } from "./lair";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/${path}`, import.meta.url), "utf8")) as unknown;
const troops = Object.fromEntries(troopListSchema.parse(read("battle/troops.json")).map((t) => [t.id, t]));
const wilds = troopWildsSchema.parse(read("battle/wilds.json"));
const { lair: rules } = campaignSchema.parse(read("battle/campaign.json"));

describe("lairs of the big battles", () => {
  it("fills every lair with beasts of its terrain, about as strong as its level says", () => {
    for (const terrain of terrainIds) {
      const local = new Set(wilds.byTerrain[terrain]?.map((w) => w.troop));
      for (let level = 1; level <= 3; level++) {
        for (let i = 0; i < 20; i++) {
          const lair = { id: `lair-${i}`, level, terrain };
          const army = lairArmy(lair, troops, wilds, rules);
          expect(lairArmy(lair, troops, wilds, rules)).toEqual(army);
          expect(army.squads.length).toBeGreaterThanOrEqual(2);
          expect(army.squads.every((s) => local.has(s.troop))).toBe(true);
          const share = army.worth / lairLevel(rules, level).worth;
          expect(share, `${terrain} ${level} ${JSON.stringify(army)}`).toBeGreaterThan(0.75);
          expect(share, `${terrain} ${level} ${JSON.stringify(army)}`).toBeLessThan(1.4);
          expect(army.squads.filter((s) => s.hero)).toHaveLength(level === 3 ? 1 : 0);
        }
      }
    }
  });

  it("makes lairs differ: who lives there, how they fight and what they keep", () => {
    const seen = new Map<string, Set<string>>();
    for (const terrain of terrainIds) {
      for (let i = 0; i < 60; i++) {
        const army = lairArmy({ id: `l-${i}`, level: 2, terrain }, troops, wilds, rules);
        const kind = rules.kinds.find((k) => k.name === army.name);
        expect(kind, army.name).toBeDefined();
        seen.set(terrain, (seen.get(terrain) ?? new Set()).add(army.name));
        for (const { troop } of army.squads) {
          const { class: own, traits } = troops[troop] as (typeof troops)[string];
          if (kind?.classes.length) expect(kind.classes).toContain(own);
          if (kind?.traits.length) expect(traits.some((t) => kind.traits.includes(t))).toBe(true);
        }
        // An ambush needs somebody for the road and for both sides of it.
        if (army.flanks) expect(army.squads.length).toBeGreaterThanOrEqual(3);
        const early = lairArmy({ id: `l-${i}`, level: 1, terrain }, troops, wilds, rules);
        expect(early.flanks).toBe(false);
      }
    }
    for (const [terrain, names] of seen) expect(names.size, terrain).toBeGreaterThanOrEqual(3);
    const loot = Array.from({ length: 40 }, (_, i) => JSON.stringify(lairLoot({ id: `l-${i}`, level: 1 }, rules)));
    expect(new Set(loot).size).toBeGreaterThanOrEqual(4);
    expect(lairLoot({ id: "x", level: 2 }, rules).gold).toBeGreaterThanOrEqual(lairLevel(rules, 2).loot.gold ?? 0);
  });

  it("has a beast of the day with somebody beside it", () => {
    const names = new Set<string>();
    for (const terrain of terrainIds) {
      for (let i = 0; i < 30; i++) {
        const level = beastLevel(rules);
        const army = lairArmy({ id: `b-${i}`, level, terrain }, troops, wilds, rules);
        names.add(army.name);
        expect(army.beast?.troop).toBe(army.squads[0]?.troop);
        expect(army.face).toBe(army.beast?.troop);
        expect(army.squads.length).toBeGreaterThanOrEqual(3);
        const share = army.worth / lairLevel(rules, level).worth;
        expect(share, `${terrain} ${JSON.stringify(army)}`).toBeGreaterThan(0.75);
        expect(share, `${terrain} ${JSON.stringify(army)}`).toBeLessThan(1.3);
      }
    }
    expect(names.size).toBe(rules.beast.troops.length);
  });

  it("fights like the last level above the last level", () => {
    expect(lairLevel(rules, 9)).toBe(rules.levels.at(-1));
    expect(lairLevel(rules, 0)).toBe(rules.levels[0]);
  });
});
