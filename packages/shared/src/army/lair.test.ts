import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignSchema } from "../content/campaign";
import { troopWildsSchema } from "../content/dwellings";
import { troopListSchema } from "../content/field";
import { terrainIds } from "../content/schemas";
import { lairArmy, lairLevel } from "./lair";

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

  it("fights like the last level above the last level", () => {
    expect(lairLevel(rules, 9)).toBe(rules.levels.at(-1));
    expect(lairLevel(rules, 0)).toBe(rules.levels[0]);
  });
});
