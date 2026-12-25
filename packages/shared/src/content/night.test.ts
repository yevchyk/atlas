import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { troopWorth } from "../army/army";
import { troopListSchema } from "./field";
import {
  crowdOf,
  hordeOf,
  lastNight,
  type NightRow,
  nextNight,
  nextWave,
  nightLoot,
  nightRulesSchema,
  nightsLater,
  waveWorth,
  whoStays,
} from "./night";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
const rules = nightRulesSchema.parse(read("night.json"));
const troops = Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]));
const at = (iso: string) => Date.parse(iso);

describe("the night horde", () => {
  it("comes at the same hour of the wall clock, in winter and in summer", () => {
    // 03:00 in Kyiv is 01:00 UTC in winter and 00:00 UTC in summer.
    expect(lastNight(at("2026-12-25T00:59:00Z"), rules).date).toBe("2026-12-24");
    const winter = lastNight(at("2026-12-25T01:00:00Z"), rules);
    expect(winter.date).toBe("2026-12-25");
    expect(winter.strikesAt).toBe(at("2026-12-25T01:00:00Z"));
    expect(winter.tellsAt).toBe(at("2026-12-25T06:00:00Z"));
    expect(lastNight(at("2026-07-10T12:00:00Z"), rules).strikesAt).toBe(at("2026-07-10T00:00:00Z"));
    expect(nextNight(at("2026-12-31T20:00:00Z"), rules).date).toBe("2027-01-01");
  });

  it("changes from night to night and brings all hordes in turn", () => {
    const days = rules.hordes.map((_, i) => ({ date: `2026-12-${20 + i}` }));
    expect(new Set(days.map((d) => hordeOf(d, rules).id)).size).toBe(rules.hordes.length);
    for (const horde of rules.hordes) for (const id of horde.troops) expect(troops[id], id).toBeDefined();
  });

  it("can be known for the nights ahead: other hordes, each stronger than the one before", () => {
    const tonight = nextNight(at("2026-12-30T20:00:00Z"), rules);
    const ahead = [0, 1, 2, 3].map((n) => nightsLater(tonight, n, rules));
    expect(ahead.map((n) => n.date)).toEqual(["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    const crowds = ahead.map((night, n) => crowdOf(night, n, rules, troops));
    expect(new Set(crowds.map((c) => c.name)).size).toBe(4);
    for (const [n, { squads }] of crowds.entries()) {
      const worth = squads.reduce((sum, s) => {
        const troop = troops[s.troop];
        return troop ? sum + troopWorth(troop, s.count) : sum;
      }, 0);
      expect(worth / waveWorth(n, rules)).toBeGreaterThan(0.75);
      expect(worth / waveWorth(n, rules)).toBeLessThan(1.25);
    }
  });

  it("grows with every held night and forgives a defeat", () => {
    const nights: NightRow[] = [];
    for (const won of [true, true, true, true, false, true]) {
      const last = nights.at(-1) ?? null;
      nights.push({ wave: nextWave(last, rules), held: won ? (last?.held ?? 0) + 1 : 0 });
    }
    expect(nights.map((n) => n.wave)).toEqual([0, 1, 2, 3, 4, 2]);
    expect(nights.map((n) => n.held)).toEqual([1, 2, 3, 4, 0, 1]);
    expect(waveWorth(3, rules)).toBeGreaterThan(waveWorth(0, rules));
    expect(waveWorth(10_000, rules)).toBe(rules.worth.most);
  });

  it("pays more for a stronger horde, up to a limit", () => {
    expect(nightLoot(0, rules)).toEqual(rules.loot);
    expect(nightLoot(4, rules).gold).toBeGreaterThan(rules.loot.gold ?? 0);
    expect(nightLoot(10_000, rules).gold).toBe(rules.lootMost);
  });

  it("leaves a part of the largest crowd to those who hold several nights in a row", () => {
    const squads = [
      { troop: "vepr", count: 5 },
      { troop: "wolf", count: 30 },
    ];
    const { every, share } = rules.joins;
    expect(whoStays(squads, every, troops, rules)).toEqual({ wolf: Math.floor((30 * share) / 100) });
    expect(whoStays(squads, every + 1, troops, rules)).toEqual({});
    expect(whoStays(squads, 0, troops, rules)).toEqual({});
  });
});
