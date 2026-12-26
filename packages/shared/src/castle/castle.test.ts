import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { rarityIds } from "../content/schemas";
import { cellCenter, cellOf, parentCell } from "../geo/cells";
import { castleRulesSchema, relocateAfter } from "./castle";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const rules = castleRulesSchema.parse(read("content/castle/rules.json"));

describe("content/castle/rules.json", () => {
  it("offers only existing factions", () => {
    const factions = new Set((read("content/factions.json") as Array<{ id: string }>).map((f) => f.id));
    for (const id of rules.factions) expect(factions).toContain(id);
  });

  it("prices recruits of every rarity", () => {
    for (const rarity of rarityIds) expect(Object.keys(rules.recruit.cost[rarity] ?? {}).length).toBeGreaterThan(0);
  });

  it("rejects a public resolution as fine as the world cells", () => {
    expect(() => castleRulesSchema.parse({ ...rules, publicResolution: 9 })).toThrow();
  });
});

describe("castle helpers", () => {
  it("finds the coarser cell that holds a world cell", () => {
    const cell = cellOf({ lat: 50.4501, lng: 30.5234 });
    const parent = parentCell(cell, rules.publicResolution);
    expect(cellOf(cellCenter(cell), rules.publicResolution)).toBe(parent);
  });

  it("allows the first move at once and the next ones after the cooldown", () => {
    const month = { relocateCooldownDays: 30, firstMoveFree: true };
    expect(relocateAfter(0, 0, month)).toBe(0);
    expect(relocateAfter(0, 1, month)).toBe(30 * 86_400_000);
    expect(relocateAfter(0, 0, { ...month, firstMoveFree: false })).toBe(30 * 86_400_000);
  });
});
