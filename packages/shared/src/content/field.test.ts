import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { modelRecipeSchema, terrainIds } from "..";
import { spellsKnown } from "./campaign";
import { type TroopDwelling, troopDwellingListSchema, troopWildsSchema } from "./dwellings";
import { fieldMapSchema, fieldRulesSchema, fieldScenarioSchema, troopListSchema } from "./field";
import { fortRulesSchema } from "./fort";
import { playerNationSchema } from "./models";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content");
const read = (path: string): unknown => JSON.parse(readFileSync(join(content, path), "utf8"));
const files = (path: string) => readdirSync(join(content, path)).filter((f) => f.endsWith(".json"));

const models = files("models").map((file) => ({ file, recipe: modelRecipeSchema.parse(read(`models/${file}`)) }));
const troops = troopListSchema.parse(read("battle/troops.json"));
const maps = files("battle/fields").map((file) => ({ file, map: fieldMapSchema.parse(read(`battle/fields/${file}`)) }));
const scenarios = files("battle/scenarios").map((file) => ({
  file,
  scenario: fieldScenarioSchema.parse(read(`battle/scenarios/${file}`)),
}));
const dwellings = troopDwellingListSchema.parse(read("battle/dwellings.json"));
const wilds = troopWildsSchema.parse(read("battle/wilds.json"));

const fort = fortRulesSchema.parse(read("battle/fort.json"));

const modelIds = new Set(models.map((m) => m.recipe.id));
const troopIds = new Set(troops.map((t) => t.id));
const unique = (list: readonly string[]) => new Set(list).size === list.length;

describe("content of the big battles", () => {
  it("has rules that pass the schema", () => {
    expect(() => fieldRulesSchema.parse(read("battle/field.json"))).not.toThrow();
  });

  it("names files after the ids inside", () => {
    for (const { file, recipe } of models) expect(file).toBe(`${recipe.id}.json`);
    for (const { file, map } of maps) expect(file).toBe(`${map.id}.json`);
    for (const { file, scenario } of scenarios) expect(file).toBe(`${scenario.id}.json`);
  });

  it("gives every troop a figure and an id of its own", () => {
    expect(unique(troops.map((t) => t.id))).toBe(true);
    for (const t of troops) expect(modelIds, t.id).toContain(t.model);
  });

  it("fields only known troops, heroes and maps in scenarios", () => {
    const mapIds = maps.map((m) => m.map.id);
    for (const { scenario } of scenarios) {
      expect(mapIds).toContain(scenario.map);
      for (const s of [...scenario.attacker.squads, ...scenario.defender.squads]) {
        expect(troopIds, scenario.id).toContain(s.troop);
        if (s.hero) expect(modelIds, scenario.id).toContain(s.hero.model);
      }
    }
  });

  it("lets a player get every troop: from a building or on the map", () => {
    const fromBuildings = dwellings.flatMap((d) => d.fighters.map((f) => f.troop));
    const fromMap = terrainIds.flatMap((t) => (wilds.byTerrain[t] ?? []).map((w) => w.troop));
    const sources = new Set([...fromBuildings, ...fromMap]);
    // Helpers that the price of a siege buys never stay with the player.
    const engines = fort.siege.engines.map((e) => e.troop);
    for (const id of [...sources, ...engines]) expect(troopIds).toContain(id);
    expect([...troopIds].filter((id) => !sources.has(id))).toEqual(engines);
  });

  it("defends every nation's castle with troops and figures the game knows", () => {
    const { militia, castellans } = fort.garrison;
    for (const nation of playerNationSchema.options) {
      for (const troop of militia[nation] ?? []) expect(troopIds).toContain(troop);
      expect(modelIds).toContain(castellans[nation]?.model);
    }
  });

  it("puts somebody on every terrain and buildings in every nation", () => {
    for (const t of terrainIds) expect(wilds.byTerrain[t]?.length, t).toBeGreaterThan(0);
    for (const nation of ["volnytsia", "kniazivstvo", "zona"]) {
      expect(dwellings.some((d) => d.nation === nation && !d.needsCard)).toBe(true);
    }
    expect(unique(dwellings.map((d) => d.id))).toBe(true);
  });

  it("refuses a building whose fighters disagree about its levels", () => {
    const [first] = dwellings as [TroopDwelling, ...TroopDwelling[]];
    const broken = {
      ...first,
      fighters: [
        { troop: "kozak", share: [50, 50], perWeek: [1, 2] },
        { troop: "vershnyk", share: [50], perWeek: [1] },
      ],
    };
    expect(troopDwellingListSchema.safeParse([broken]).success).toBe(false);
  });
});

describe("spells of a leader", () => {
  it("open one after another with the level", () => {
    const list = ["fire-rain", "fog", "regrowth", "rally-call"] as const;
    const byLevel = [2, 2, 3];
    expect(spellsKnown(list, 1, byLevel)).toEqual({
      spells: ["fire-rain", "fog"],
      next: { spell: "regrowth", level: 3 },
    });
    expect(spellsKnown(list, 3, byLevel)).toEqual({ spells: ["fire-rain", "fog", "regrowth"], next: null });
    expect(spellsKnown(list.slice(0, 1), 9, byLevel)).toEqual({ spells: ["fire-rain"], next: null });
  });
});
