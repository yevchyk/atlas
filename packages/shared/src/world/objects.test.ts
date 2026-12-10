import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { terrainIds } from "../content/schemas";
import { cellsWithinRadius } from "../geo/cells";
import { periodBounds, periodOf, planCell, worldObjectsConfigSchema } from "./objects";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const raw = JSON.parse(readFileSync(resolve(repoRoot, "content/world/objects.json"), "utf8"));
const config = worldObjectsConfigSchema.parse(raw);

const kyivCells = cellsWithinRadius({ lat: 50.4501, lng: 30.5234 }, 2000);

describe("content/world/objects.json", () => {
  it("is valid", () => {
    const result = worldObjectsConfigSchema.safeParse(raw);
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it("rejects a catalogue that leaves a terrain without objects", () => {
    const broken = structuredClone(raw);
    for (const object of broken.objects) delete object.terrainWeights.water;
    expect(worldObjectsConfigSchema.safeParse(broken).success).toBe(false);
  });

  it("rejects a per-cell count of zero", () => {
    const broken = structuredClone(raw);
    broken.perCell = { counts: [0, 1], weights: [1, 1] };
    expect(worldObjectsConfigSchema.safeParse(broken).success).toBe(false);
  });
});

describe("periods", () => {
  it("splits time into UTC-aligned periods", () => {
    const t = Date.UTC(2026, 11, 8, 13, 0);
    const period = periodOf(t, 24);
    const { start, end } = periodBounds(period, 24);
    expect(start).toBe(Date.UTC(2026, 11, 8));
    expect(end).toBe(Date.UTC(2026, 11, 9));
    expect(periodOf(end, 24)).toBe(period + 1);
  });
});

describe("planCell", () => {
  it("is deterministic: same cell and period, same objects", () => {
    for (const cell of kyivCells.slice(0, 50)) {
      const input = { cell, period: 20_000, terrain: "forest", allowedShare: 1 };
      expect(planCell(input, config)).toEqual(planCell({ ...input }, config));
    }
  });

  it("changes between periods", () => {
    const plans = (period: number) =>
      kyivCells.map((cell) => planCell({ cell, period, terrain: "meadow", allowedShare: 1 }, config));
    expect(plans(1)).not.toEqual(plans(2));
  });

  it("keeps the minimum density on every terrain", () => {
    for (const terrain of terrainIds) {
      for (const [i, cell] of kyivCells.entries()) {
        const objects = planCell({ cell, period: i, terrain, allowedShare: 0.5 }, config);
        expect(objects.length).toBeGreaterThanOrEqual(1);
        expect(objects.length).toBeLessThanOrEqual(3);
      }
    }
  });

  it("puts nothing into cells that are almost entirely forbidden", () => {
    expect(
      planCell({ cell: kyivCells[0] as string, period: 1, terrain: "forest", allowedShare: 0.01 }, config),
    ).toEqual([]);
  });

  it("follows the terrain: forests get sawmills, never gem shoals", () => {
    const kinds = new Map<string, number>();
    for (const [i, cell] of kyivCells.entries()) {
      for (const object of planCell({ cell, period: i, terrain: "forest", allowedShare: 1 }, config)) {
        kinds.set(object.kind, (kinds.get(object.kind) ?? 0) + 1);
      }
    }
    const total = [...kinds.values()].reduce((a, b) => a + b, 0);
    expect((kinds.get("sawmill") ?? 0) / total).toBeGreaterThan(0.5);
    expect(kinds.get("gem-shoal") ?? 0).toBe(0);
  });

  it("gives every object a stable unique id", () => {
    const ids = kyivCells.flatMap((cell) =>
      planCell({ cell, period: 5, terrain: "center", allowedShare: 1 }, config).map((o) => o.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});
