import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { castleRulesSchema } from "./castle";
import { goldValue, plunderCeiling, siegeEngineCost } from "./siege";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const rules = castleRulesSchema.parse(JSON.parse(readFileSync(resolve(repoRoot, "content/castle/rules.json"), "utf8")));
const { siege, market } = rules;

describe("siege engines", () => {
  it("start from 1 km of the castle's public point (owner's decision)", () => {
    expect(siege.radiusMeters).toBe(1000);
  });

  it("cost the base against an equal and less against a stronger castle, never below the floor", () => {
    expect(siegeEngineCost(5, 5, 0, market.values, siege)).toEqual(siege.engineCost.base);
    const stronger = siegeEngineCost(5, 7, 0, market.values, siege);
    expect(goldValue(stronger, market.values)).toBeLessThan(goldValue(siege.engineCost.base, market.values));
    const muchStronger = siegeEngineCost(1, 50, 0, market.values, siege);
    expect(goldValue(muchStronger, market.values)).toBeGreaterThanOrEqual(
      Math.floor(goldValue(siege.engineCost.base, market.values) * siege.engineCost.minShare),
    );
  });

  it("cost more the weaker the defender", () => {
    const one = goldValue(siegeEngineCost(6, 5, 0, market.values, siege), market.values);
    const three = goldValue(siegeEngineCost(8, 5, 0, market.values, siege), market.values);
    expect(one).toBeGreaterThan(goldValue(siege.engineCost.base, market.values));
    expect(three).toBeGreaterThan(one);
  });

  it("never make besieging a weaker castle pay, however full its storage", () => {
    for (const caps of [{ gold: 2000 }, { gold: 40_000, wood: 200, ore: 200 }, { gold: 1_000_000 }]) {
      const ceiling = plunderCeiling(caps, market.values, siege);
      for (const gap of [1, 2, 5]) {
        const cost = siegeEngineCost(5 + gap, 5, ceiling, market.values, siege);
        expect(goldValue(cost, market.values)).toBeGreaterThan(ceiling);
      }
    }
  });
});
