import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Building, buildingSchema } from "../content/schemas";
import { castleRulesSchema } from "./castle";
import { castleIncome, castleRescue, castleStorage, runCastle } from "./income";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const all: Building[] = (read("content/buildings.json") as unknown[]).map((b) => buildingSchema.parse(b));
const { income: rules } = castleRulesSchema.parse(read("content/castle/rules.json"));
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("castle income", () => {
  it("comes from the town hall's level", () => {
    expect(castleIncome(all, { "town-hall": 1 })).toEqual({ gold: 500 });
    expect(castleIncome(all, { "town-hall": 3 })).toEqual({ gold: 2000 });
    expect(castleIncome(all, {})).toEqual({});
  });

  it("an infirmary brings back more of the fallen with every level", () => {
    expect(castleRescue(all, {})).toBe(0);
    expect(castleRescue(all, { "town-hall": 3 })).toBe(0);
    const [first, second] = [castleRescue(all, { infirmary: 1 }), castleRescue(all, { infirmary: 2 })];
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
  });

  it("is capped by the base storage, raised by the storage building", () => {
    expect(castleStorage(all, {}, rules.baseStorage)).toEqual({ gold: 2000 });
    expect(castleStorage(all, { storage: 1 }, rules.baseStorage)).toEqual({ gold: 6000, wood: 50, ore: 50 });
  });

  it("accrues lazily: half a day of a level-1 hall is 250 gold", () => {
    const run = runCastle({
      all,
      levels: { "town-hall": 1 },
      queue: [],
      stored: {},
      accruedAt: 0,
      now: 12 * HOUR,
      baseStorage: rules.baseStorage,
    });
    expect(run.stored.gold).toBeCloseTo(250, 6);
    expect(run.fullAt).toBe(12 * HOUR + (1750 / 500) * DAY);
  });

  it("stops at the cap", () => {
    const run = runCastle({
      all,
      levels: { "town-hall": 1 },
      queue: [],
      stored: {},
      accruedAt: 0,
      now: 30 * DAY,
      baseStorage: rules.baseStorage,
    });
    expect(run.stored.gold).toBe(2000);
    expect(run.fullAt).toBe(30 * DAY);
  });

  it("switches to the new rate and cap the moment a construction finishes", () => {
    const run = runCastle({
      all,
      levels: { "town-hall": 1, storage: 1 },
      queue: [{ building: "town-hall", level: 2, startedAt: 0, finishesAt: 6 * HOUR }],
      stored: {},
      accruedAt: 0,
      now: 12 * HOUR,
      baseStorage: rules.baseStorage,
    });
    // 6 h at 500/day, then 6 h at 1000/day.
    expect(run.stored.gold).toBeCloseTo(125 + 250, 6);
    expect(run.levels["town-hall"]).toBe(2);
    expect(run.income).toEqual({ gold: 1000 });
    expect(run.finished).toHaveLength(1);
    expect(run.running).toEqual([]);
  });

  it("gives the same result read in one go or step by step", () => {
    const queue = [{ building: "town-hall", level: 2, startedAt: 0, finishesAt: 5 * HOUR }];
    const base = { all, levels: { "town-hall": 1 }, stored: {}, accruedAt: 0, baseStorage: rules.baseStorage };
    const once = runCastle({ ...base, queue, now: 20 * HOUR });
    const first = runCastle({ ...base, queue, now: 3 * HOUR });
    const second = runCastle({
      ...base,
      levels: first.levels,
      queue: first.running,
      stored: first.stored,
      accruedAt: 3 * HOUR,
      now: 20 * HOUR,
    });
    expect(second.stored.gold).toBeCloseTo(once.stored.gold ?? 0, 6);
    expect(second.levels).toEqual(once.levels);
  });
});

describe("recruit growth", () => {
  const growth = { capWeeks: 2, firstWeekAtOnce: true };
  const WEEK = 7 * DAY;
  const base = { all, stored: {}, accruedAt: 0, baseStorage: rules.baseStorage, growth };

  it("comes from the dwellings' levels, for the creatures they unlock", () => {
    expect(runCastle({ ...base, levels: { "grove-dwelling-1": 2 }, queue: [], now: 0 }).recruitRates).toEqual({
      "moss-sentinel": 2,
      "willow-healer": 2,
    });
  });

  it("grows lazily up to the cap, with the first week ready when the dwelling is built", () => {
    const queue = [{ building: "grove-dwelling-1", level: 1, startedAt: 0, finishesAt: HOUR }];
    const justBuilt = runCastle({ ...base, levels: { "town-hall": 1 }, queue, now: HOUR });
    expect(justBuilt.recruits).toEqual({ "moss-sentinel": 1, "willow-healer": 1 });
    const halfWeek = runCastle({ ...base, levels: { "town-hall": 1 }, queue, now: HOUR + WEEK / 2 });
    expect(halfWeek.recruits["moss-sentinel"]).toBeCloseTo(1.5, 6);
    const later = runCastle({ ...base, levels: { "town-hall": 1 }, queue, now: 10 * WEEK });
    expect(later.recruits).toEqual({ "moss-sentinel": 2, "willow-healer": 2 });
    expect(later.recruitCaps).toEqual({ "moss-sentinel": 2, "willow-healer": 2 });
  });

  it("does not give the first week again for an upgrade", () => {
    const queue = [{ building: "grove-dwelling-1", level: 2, startedAt: 0, finishesAt: HOUR }];
    const upgraded = runCastle({ ...base, levels: { "grove-dwelling-1": 1 }, recruits: {}, queue, now: HOUR });
    expect(upgraded.recruits["moss-sentinel"] ?? 0).toBeCloseTo(1 / (7 * 24), 6);
  });
});

describe("after a lost siege", () => {
  const base = { all, stored: {}, accruedAt: 0, queue: [], baseStorage: rules.baseStorage };

  it("damaged buildings stand but do not work", () => {
    const run = runCastle({ ...base, levels: { "town-hall": 1, market: 1 }, damaged: ["market"], now: 12 * HOUR });
    expect(run.levels).toEqual({ "town-hall": 1, market: 1 });
    expect(run.working).toEqual({ "town-hall": 1 });
    const hallDown = runCastle({ ...base, levels: { "town-hall": 1 }, damaged: ["town-hall"], now: 12 * HOUR });
    expect(hallDown.stored.gold ?? 0).toBe(0);
  });

  it("income runs at the debuff share until it ends, then in full", () => {
    const run = runCastle({
      ...base,
      levels: { "town-hall": 1 },
      debuff: { until: 6 * HOUR, share: 0.5 },
      now: 12 * HOUR,
    });
    // 6 h at 250/day, then 6 h at 500/day.
    expect(run.stored.gold).toBeCloseTo((6 * 250 + 6 * 500) / 24, 6);
    expect(run.income).toEqual({ gold: 500 });
    const during = runCastle({
      ...base,
      levels: { "town-hall": 1 },
      debuff: { until: 6 * HOUR, share: 0.5 },
      now: HOUR,
    });
    expect(during.income).toEqual({ gold: 250 });
  });
});
