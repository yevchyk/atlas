import { describe, expect, it } from "vitest";
import type { SiegeRules } from "./castle";
import { goldValue, plunderCeiling, siegeEngineCost, siegePlunder } from "./siege";

// Synthetic rules and prices so the expected numbers can be worked out by hand.
const values = { gold: 1, wood: 100 };
const engineCost: SiegeRules["engineCost"] = {
  base: { gold: 1000, wood: 10 }, // worth 2000 gold
  perLevelBelow: 0.5,
  perLevelAbove: 0.2,
  minShare: 0.4,
  weakerMargin: 1.5,
};
const rules = { engineCost, plunderShare: 0.3 } as SiegeRules;
const withCost = (patch: Partial<SiegeRules["engineCost"]>) =>
  ({ ...rules, engineCost: { ...engineCost, ...patch } }) as SiegeRules;

describe("goldValue edge cases", () => {
  it("is zero for no resources", () => {
    expect(goldValue({}, values)).toBe(0);
  });

  it("counts a resource with no market value as worth nothing", () => {
    expect(goldValue({ gold: 10, gems: 5 }, values)).toBe(10);
  });

  it("treats a missing amount as zero", () => {
    expect(goldValue({ gold: undefined, wood: 2 }, values)).toBe(200);
  });
});

describe("plunderCeiling", () => {
  it("is the plunder share of the caps' gold value", () => {
    expect(plunderCeiling({ gold: 1000, wood: 10 }, values, rules)).toBeCloseTo(600, 9);
  });

  it("is zero when nothing can be plundered", () => {
    expect(plunderCeiling({ gold: 1000 }, values, { ...rules, plunderShare: 0 })).toBe(0);
    expect(plunderCeiling({}, values, rules)).toBe(0);
  });
});

describe("siegeEngineCost against a stronger or equal defender", () => {
  it("costs exactly the base against the same level, whatever the loot ceiling", () => {
    expect(siegeEngineCost(5, 5, 1_000_000, values, rules)).toEqual({ gold: 1000, wood: 10 });
  });

  it("gets cheaper by perLevelAbove for each level the defender is above", () => {
    expect(siegeEngineCost(5, 6, 0, values, rules)).toEqual({ gold: 800, wood: 8 });
  });

  it("never drops below minShare of the base", () => {
    expect(siegeEngineCost(5, 8, 0, values, rules)).toEqual({ gold: 400, wood: 4 });
    expect(siegeEngineCost(1, 100, 0, values, rules)).toEqual({ gold: 400, wood: 4 });
  });

  it("ignores the loot ceiling when the defender is stronger", () => {
    expect(siegeEngineCost(5, 6, 1_000_000, values, rules)).toEqual({ gold: 800, wood: 8 });
  });

  it("is free (empty) when minShare is 0 and the defender is far stronger", () => {
    expect(siegeEngineCost(1, 50, 0, values, withCost({ minShare: 0 }))).toEqual({});
  });
});

describe("siegeEngineCost against a weaker defender", () => {
  it("gets dearer by perLevelBelow for each level the defender is below", () => {
    expect(siegeEngineCost(7, 5, 0, values, rules)).toEqual({ gold: 2000, wood: 20 });
  });

  it("is raised to weakerMargin times the loot ceiling when that is higher", () => {
    // 4000 gold of loot × 1.5 / 2000 base value = factor 3.
    expect(siegeEngineCost(6, 5, 4000, values, rules)).toEqual({ gold: 3000, wood: 30 });
  });

  it("keeps the level factor when the loot ceiling is small", () => {
    expect(siegeEngineCost(6, 5, 100, values, rules)).toEqual({ gold: 1500, wood: 15 });
  });

  it("does not divide by zero when the base has no market value", () => {
    const cost = siegeEngineCost(6, 5, 1_000_000, {}, rules);
    expect(cost).toEqual({ gold: 1500, wood: 15 });
  });
});

describe("siegeEngineCost rounding", () => {
  it("rounds each resource up, so a small share never becomes free", () => {
    const tiny = withCost({ base: { gold: 5, wood: 1 } });
    expect(siegeEngineCost(5, 6, 0, values, tiny)).toEqual({ gold: 4, wood: 1 });
  });

  it("leaves out resources whose base is zero", () => {
    const cost = siegeEngineCost(5, 5, 0, values, withCost({ base: { gold: 1000, ore: 0 } }));
    expect(cost).toEqual({ gold: 1000 });
    expect("ore" in cost).toBe(false);
  });
});

describe("siegePlunder", () => {
  it("takes the plunder share of each stored resource, rounded down", () => {
    expect(siegePlunder({ gold: 1001, wood: 7 }, rules)).toEqual({ gold: 300, wood: 2 });
  });

  it("leaves out resources whose share rounds down to nothing", () => {
    const plunder = siegePlunder({ gold: 100, wood: 3, ore: 0 }, rules);
    expect(plunder).toEqual({ gold: 30 });
    expect(Object.keys(plunder)).toEqual(["gold"]);
  });

  it("treats a missing amount as nothing stored", () => {
    expect(siegePlunder({ gold: undefined, wood: 10 }, rules)).toEqual({ wood: 3 });
  });

  it("takes nothing at share 0 and everything at share 1", () => {
    const stored = { gold: 123, wood: 4 };
    expect(siegePlunder(stored, { plunderShare: 0 })).toEqual({});
    expect(siegePlunder(stored, { plunderShare: 1 })).toEqual(stored);
  });

  it("never takes more than is stored and does not touch the input", () => {
    const stored = { gold: 999, wood: 1, ore: 50 };
    const copy = { ...stored };
    const plunder = siegePlunder(stored, rules);
    expect(stored).toEqual(copy);
    for (const [resource, taken] of Object.entries(plunder)) {
      expect(taken).toBeLessThanOrEqual(stored[resource as keyof typeof stored]);
    }
  });

  it("is within the plunder ceiling when storage is full", () => {
    const caps = { gold: 2001, wood: 33 };
    const plunder = siegePlunder(caps, rules);
    expect(goldValue(plunder, values)).toBeLessThanOrEqual(plunderCeiling(caps, values, rules));
  });
});
