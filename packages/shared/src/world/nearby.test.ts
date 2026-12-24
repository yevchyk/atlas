import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { nearbyConfigSchema, windowOf } from "./nearby";
import { periodOf, worldObjectsConfigSchema } from "./objects";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const nearby = nearbyConfigSchema.parse(read("content/world/nearby.json"));
const objects = worldObjectsConfigSchema.parse(read("content/world/objects.json"));

describe("content/world/nearby.json", () => {
  it("shows enough to choose from, and something new after a walk", () => {
    expect(nearby.count).toBe(20);
    expect(nearby.maxDriftMeters).toBeLessThan(nearby.searchRadiusMeters);
  });

  it("uses windows that never straddle two object periods", () => {
    expect(objects.periodHours % nearby.windowHours).toBe(0);
  });

  it("searches no wider than the maximum", () => {
    expect(nearby.searchRadiusMeters).toBeLessThanOrEqual(nearby.maxSearchRadiusMeters);
  });
});

describe("windowOf", () => {
  it("nests windows inside periods", () => {
    const start = Date.UTC(2026, 11, 8);
    const windows = new Set<number>();
    for (let hour = 0; hour < 24; hour++) {
      const t = start + hour * 3_600_000;
      windows.add(windowOf(t, nearby.windowHours));
      expect(periodOf(t, objects.periodHours)).toBe(periodOf(start, objects.periodHours));
    }
    expect(windows.size).toBe(24 / nearby.windowHours);
  });
});
