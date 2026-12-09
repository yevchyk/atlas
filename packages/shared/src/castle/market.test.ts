import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Building, buildingSchema, resourceIds } from "../content/schemas";
import { castleRulesSchema } from "./castle";
import { marketQuote, marketRate } from "./market";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const all: Building[] = (read("content/buildings.json") as unknown[]).map((b) => buildingSchema.parse(b));
const { values } = castleRulesSchema.parse(read("content/castle/rules.json")).market;

describe("castle market", () => {
  it("values every resource", () => {
    for (const id of resourceIds) expect(values[id]).toBeGreaterThan(0);
  });

  it("gets a better rate with the market's level, none without a market", () => {
    expect(marketRate(all, { "town-hall": 3 })).toBe(0);
    const rates = [1, 2, 3].map((level) => marketRate(all, { market: level }));
    expect(rates).toEqual([...rates].sort((a, b) => a - b));
    expect(rates[0]).toBeGreaterThan(0);
    expect(rates[2]).toBeLessThan(1);
  });

  it("pays the given value times the rate, in whole units, rounded down", () => {
    // 10 wood = 500 gold of value; at 50% that is 250 gold, or 1 crystal (150) and change.
    expect(marketQuote(values, 0.5, "wood", 10, "gold")).toBe(250);
    expect(marketQuote(values, 0.5, "wood", 10, "crystal")).toBe(1);
    expect(marketQuote(values, 0.5, "gold", 99, "wood")).toBe(0);
    expect(marketQuote(values, 0.8, "gold", 1000, "wood")).toBe(16);
    expect(marketQuote(values, 0.8, "gold", 1000, "gold")).toBe(0);
    expect(marketQuote(values, 0, "gold", 1000, "wood")).toBe(0);
  });

  it("cannot be used to make value from nothing by trading back and forth", () => {
    let gold = 10_000;
    for (let i = 0; i < 5; i++) {
      const wood = marketQuote(values, 0.8, "gold", gold, "wood");
      gold = marketQuote(values, 0.8, "wood", wood, "gold");
    }
    expect(gold).toBeLessThan(10_000);
  });
});
