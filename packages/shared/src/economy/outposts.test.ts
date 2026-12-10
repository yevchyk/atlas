import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { worldObjectsConfigSchema } from "../world/objects";
import { accrue, objectResource, outpostConfigSchema, productionRates, rareResources, splitWhole } from "./outposts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const outposts = outpostConfigSchema.parse(read("content/world/outposts.json"));
const catalogue = worldObjectsConfigSchema.parse(read("content/world/objects.json"));

describe("content/world/outposts.json", () => {
  it("is valid and caps every resource", () => {
    expect(Object.keys(outposts.storageCap).sort()).toEqual(
      ["crystal", "gems", "gold", "mercury", "ore", "sulfur", "wood"].sort(),
    );
  });
});

describe("production", () => {
  it("adds up objects by resource and level", () => {
    const rates = productionRates(
      [
        { id: "a", kind: "sawmill", level: 1 },
        { id: "b", kind: "sawmill", level: 2 },
        { id: "c", kind: "fair", level: 1 },
        { id: "d", kind: "chest", level: 3 },
      ],
      catalogue,
    );
    expect(rates).toEqual({ wood: 6, gold: 40 });
  });

  it("gives a windmill a fixed rare resource", () => {
    const resource = objectResource("891f8e0de6bffff-20430-0", "rare-random");
    expect(rareResources).toContain(resource);
    expect(objectResource("891f8e0de6bffff-20430-0", "rare-random")).toBe(resource);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => objectResource(`x-${i}`, "rare-random")));
    expect(seen.size).toBe(rareResources.length);
  });
});

describe("accrue", () => {
  const caps = { wood: 60, gold: 2000 };

  it("grows linearly with time", () => {
    expect(accrue({}, { wood: 6 }, 2.5, caps)).toEqual({ wood: 15 });
    expect(accrue({ wood: 15 }, { wood: 6 }, 0.5, caps)).toEqual({ wood: 18 });
  });

  it("stops at the storage cap", () => {
    expect(accrue({ wood: 50 }, { wood: 6 }, 100, caps)).toEqual({ wood: 60 });
    expect(accrue({}, { gold: 40 }, 1000, caps)).toEqual({ gold: 2000 });
  });

  it("keeps what is stored when production stops, and never runs backwards", () => {
    expect(accrue({ wood: 12 }, {}, 10, caps)).toEqual({ wood: 12 });
    expect(accrue({ wood: 12 }, { wood: 6 }, -5, caps)).toEqual({ wood: 12 });
  });

  it("is the same in one step or many", () => {
    let stepwise = {};
    for (let i = 0; i < 10; i++) stepwise = accrue(stepwise, { wood: 6, gold: 40 }, 0.3, caps);
    const once = accrue({}, { wood: 6, gold: 40 }, 3, caps);
    expect((stepwise as { wood: number }).wood).toBeCloseTo(once.wood ?? 0, 9);
    expect((stepwise as { gold: number }).gold).toBeCloseTo(once.gold ?? 0, 9);
  });
});

describe("splitWhole", () => {
  it("pays whole units and keeps fractions", () => {
    const { whole, remainder } = splitWhole({ wood: 7.75, gold: 120, crystal: 0.4 });
    expect(whole).toEqual({ wood: 7, gold: 120 });
    expect(remainder.wood).toBeCloseTo(0.75);
    expect(remainder.crystal).toBeCloseTo(0.4);
    expect(remainder.gold).toBeUndefined();
  });
});
