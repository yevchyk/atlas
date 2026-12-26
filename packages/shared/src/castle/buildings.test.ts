import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Building, buildingSchema } from "../content/schemas";
import {
  buildingStatuses,
  buildingsFor,
  type Construction,
  cancelRefund,
  planBuild,
  settleConstruction,
} from "./buildings";
import { castleRulesSchema } from "./castle";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const all: Building[] = (read("content/buildings.json") as unknown[]).map((b) => buildingSchema.parse(b));
const rules = castleRulesSchema.parse(read("content/castle/rules.json"));
/** Without the neighbours, who help only a young castle. */
const { helpers, ...construction } = rules.construction;

describe("content/castle/rules.json starting buildings", () => {
  it("names existing common buildings at levels they have", () => {
    for (const [id, level] of Object.entries(rules.startingBuildings)) {
      const building = all.find((b) => b.id === id);
      expect(building?.faction).toBeUndefined();
      expect(level).toBeLessThanOrEqual(building?.levels.length ?? 0);
    }
  });
});

describe("neighbours", () => {
  const minutes = (levels: Record<string, number>) =>
    planBuild("storage", "iron-guild", all, levels, [], { ...construction, helpers }).plan?.minutes;

  it("build the first houses of a castle within a minute, and leave when it has grown", () => {
    const fresh = rules.startingBuildings;
    expect(minutes(fresh)).toBe(1);
    expect(minutes({ ...fresh, market: 1, infirmary: 1 })).toBe(1);
    expect(minutes({ ...fresh, market: 1, infirmary: 1, "iron-workshop-1": 1 })).toBe(30);
    const [status] = buildingStatuses("iron-guild", all, { "town-hall": 1 }, [], { ...construction, helpers }).filter(
      (b) => b.id === "market",
    );
    expect(status?.next?.minutes).toBe(1);
  });
});

describe("castle buildings", () => {
  const job = (building: string, level: number, finishesAt: number): Construction => ({
    building,
    level,
    startedAt: finishesAt - 1000,
    finishesAt,
  });

  it("counts a construction as built once its time is up, lazily", () => {
    const queue = [job("storage", 1, 100), job("market", 1, 300)];
    expect(settleConstruction({ "town-hall": 1 }, queue, 99)).toMatchObject({
      levels: { "town-hall": 1 },
      running: queue,
      finished: [],
    });
    const at200 = settleConstruction({ "town-hall": 1 }, queue, 200);
    expect(at200.levels).toEqual({ "town-hall": 1, storage: 1 });
    expect(at200.running.map((j) => j.building)).toEqual(["market"]);
    expect(settleConstruction({ "town-hall": 1 }, queue, 300).levels).toEqual({
      "town-hall": 1,
      storage: 1,
      market: 1,
    });
  });

  it("offers common buildings and the castle's own faction only", () => {
    const grove = buildingsFor("grove-wardens", all).map((b) => b.id);
    expect(grove).toContain("town-hall");
    expect(grove).toContain("grove-dwelling-1");
    expect(grove).not.toContain("iron-workshop-1");
    expect(planBuild("iron-workshop-1", "grove-wardens", all, {}, [], construction).problem).toBe("unknown_building");
  });

  it("checks requirements, the top level, the queue and the same building twice", () => {
    const start = { "town-hall": 1 };
    const ok = planBuild("storage", "iron-guild", all, start, [], construction);
    expect(ok).toEqual({
      problem: null,
      plan: { building: "storage", level: 1, cost: { gold: 800, wood: 10 }, minutes: 30 },
    });

    const needsHall = planBuild("storage", "iron-guild", all, { ...start, storage: 1 }, [], construction);
    expect(needsHall.problem).toBe("requirements");
    expect(needsHall).toMatchObject({ missing: { "town-hall": 2 } });

    expect(planBuild("town-hall", "iron-guild", all, { "town-hall": 3 }, [], construction).problem).toBe("max_level");
    const running = [job("market", 1, 10_000)];
    expect(planBuild("storage", "iron-guild", all, start, running, construction).problem).toBe("busy");
    expect(planBuild("market", "iron-guild", all, start, running, construction).problem).toBe("already_building");
    expect(
      planBuild("storage", "iron-guild", all, start, running, { ...construction, parallel: 2 }).problem,
    ).toBeNull();
  });

  it("gives back a share of the cost, rounded down", () => {
    expect(cancelRefund({ gold: 801, wood: 1, ore: 0 }, 0.5)).toEqual({ gold: 400 });
    expect(cancelRefund({ gold: 800 }, 0)).toEqual({});
  });

  it("describes every building with its next level and why it cannot start", () => {
    const statuses = buildingStatuses(
      "grove-wardens",
      all,
      { "town-hall": 1 },
      [job("storage", 1, 5000)],
      construction,
    );
    const byId = Object.fromEntries(statuses.map((s) => [s.id, s]));
    expect(byId["town-hall"]).toMatchObject({ level: 1, maxLevel: 3, problem: "busy", next: { level: 2 } });
    expect(byId.storage).toMatchObject({ level: 0, problem: "already_building", construction: { level: 1 } });
    expect(byId["grove-dwelling-1"]?.next?.cost).toEqual({ gold: 500, wood: 5 });
    expect(byId["iron-workshop-1"]).toBeUndefined();
  });
});
