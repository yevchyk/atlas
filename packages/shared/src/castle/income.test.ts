import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Building, buildingSchema } from "../content/schemas";
import { castleRulesSchema } from "./castle";
import { castleIncome, castleStorage, runCastle } from "./income";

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
