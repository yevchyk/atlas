import { describe, expect, it } from "vitest";
import { type Ability, type Building, type Creature, creatureCost, creatureSchema } from "./schemas";
import { type RawContent, requirementCycle, validateContent } from "./validate";

/**
 * Small hand-made content, independent of /content, so each rule of validateContent
 * can be broken on its own (content.test.ts covers the real files).
 */
function asset(id: string, kind = "icon") {
  return { id, path: `assets/${id}.png`, kind, source: "atlas", author: "Atlas", license: "CC0-1.0" };
}

function minimal(): RawContent {
  return {
    resources: [{ id: "gold", name: "Gold", tier: "base", bonusTerrain: ["center"], icon: "icon-gold" }],
    abilities: [
      {
        id: "thorns",
        name: "Thorns",
        description: "Hurts attackers.",
        kind: "passive",
        trigger: "on-hit",
        cost: 3,
        icon: "icon-thorns",
        effect: { target: "self", action: "damage", power: 2, scale: "flat" },
      },
    ],
    factions: [
      { id: "grove", name: "Grove", kind: "magic", description: "Forest folk." },
      { id: "forge", name: "Forge", kind: "tech", description: "Machine folk." },
    ],
    buildings: [
      {
        id: "hall",
        name: "Hall",
        description: "Centre of the castle.",
        levels: [
          { cost: { gold: 0 }, minutes: 0 },
          { cost: { gold: 100 }, minutes: 60 },
        ],
      },
      {
        id: "den",
        name: "Den",
        description: "Grove dwelling.",
        faction: "grove",
        levels: [{ cost: { gold: 50 }, minutes: 30, requires: { hall: 2 } }],
        unlocks: ["sprite"],
      },
    ],
    creatures: [
      {
        id: "sprite",
        name: "Sprite",
        lore: "Small and quick.",
        faction: "grove",
        element: "air",
        role: "melee",
        attack: "melee",
        rarity: "common",
        stats: { hp: 50, attack: 4, defense: 2, speed: 5 },
        abilities: ["thorns"],
        art: { portrait: "portrait-sprite" },
        source: "atlas",
        author: "Atlas",
      },
    ],
    manifest: {
      assets: [asset("icon-gold"), asset("icon-thorns"), asset("portrait-sprite", "portrait")],
    },
  };
}

type Mutable = {
  resources: Array<Record<string, unknown>>;
  abilities: Array<Record<string, unknown>>;
  factions: Array<Record<string, unknown>>;
  buildings: Array<Record<string, unknown> & { levels: Array<Record<string, unknown>> }>;
  creatures: Array<Record<string, unknown> & { stats: Record<string, number> }>;
  manifest: { assets: Array<Record<string, unknown>> };
};

/** Errors after changing a fresh copy of the minimal content. */
function errorsAfter(change: (raw: Mutable) => void): string[] {
  const raw = minimal() as unknown as Mutable;
  change(raw);
  return validateContent(raw as unknown as RawContent).errors;
}

function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`expected an item at ${index}`);
  return item;
}

describe("validateContent on hand-made content", () => {
  it("accepts the minimal content and fills schema defaults", () => {
    const result = validateContent(minimal());
    expect(result.errors).toEqual([]);
    const hall = result.bundle?.buildings.find((b) => b.id === "hall");
    expect(hall?.unlocks).toEqual([]);
    expect(hall?.levels[0]?.requires).toEqual({});
    expect(result.bundle?.manifest.assets.every((a) => a.placeholder === false)).toBe(true);
  });

  it("returns no bundle when anything is wrong", () => {
    const raw = minimal();
    const result = validateContent({ ...raw, factions: [] });
    expect(result.bundle).toBeUndefined();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("reports a list that is not an array instead of throwing", () => {
    const raw = minimal();
    const result = validateContent({ ...raw, resources: { gold: true } });
    expect(result.errors).toContain("resources: expected an array");
  });

  it("names the list and index of an item that fails its schema, and keeps checking the rest", () => {
    const errors = errorsAfter((raw) => {
      at(raw.creatures, 0).stats.hp = 55;
      raw.abilities.push({ id: "Bad Id" });
    });
    expect(errors.some((e) => e.startsWith("creatures[0]:"))).toBe(true);
    expect(errors.some((e) => e.startsWith("abilities[1]:"))).toBe(true);
  });

  it("reports a broken manifest", () => {
    const raw = minimal();
    const errors = validateContent({ ...raw, manifest: { assets: "none" } }).errors;
    expect(errors.some((e) => e.startsWith("manifest:"))).toBe(true);
  });

  it("reports duplicate ids in every list", () => {
    const errors = errorsAfter((raw) => {
      raw.abilities.push(structuredClone(at(raw.abilities, 0)));
      raw.factions.push(structuredClone(at(raw.factions, 0)));
      raw.buildings.push(structuredClone(at(raw.buildings, 0)));
      raw.creatures.push(structuredClone(at(raw.creatures, 0)));
      raw.manifest.assets.push(structuredClone(at(raw.manifest.assets, 0)));
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        'abilities: duplicate id "thorns"',
        'factions: duplicate id "grove"',
        'buildings: duplicate id "hall"',
        'creatures: duplicate id "sprite"',
        'manifest: duplicate id "icon-gold"',
      ]),
    );
  });

  it("reports resource and ability icons missing from the manifest", () => {
    const errors = errorsAfter((raw) => {
      raw.manifest.assets = [asset("portrait-sprite", "portrait")];
    });
    expect(errors).toEqual([
      'resource "gold": icon "icon-gold" missing from manifest',
      'ability "thorns": icon "icon-thorns" missing from manifest',
    ]);
  });

  it("reports a creature of an unknown faction", () => {
    const errors = errorsAfter((raw) => {
      at(raw.creatures, 0).faction = "nobody";
    });
    expect(errors).toEqual(['creature "sprite": unknown faction "nobody"']);
  });

  it("reports an unknown hero ability", () => {
    const errors = errorsAfter((raw) => {
      at(raw.creatures, 0).heroAbility = "no-such-ability";
    });
    expect(errors).toEqual(['creature "sprite": unknown hero ability "no-such-ability"']);
  });

  it("accepts a known hero ability", () => {
    const errors = errorsAfter((raw) => {
      at(raw.creatures, 0).heroAbility = "thorns";
    });
    expect(errors).toEqual([]);
  });

  it("reports a building that unlocks an unknown creature", () => {
    const errors = errorsAfter((raw) => {
      at(raw.buildings, 1).unlocks = ["sprite", "ghost"];
    });
    expect(errors).toEqual(['building "den": unlocks unknown creature "ghost"']);
  });

  it("names the building and level of a broken requirement", () => {
    const errors = errorsAfter((raw) => {
      at(raw.buildings, 0).levels.push({ cost: {}, minutes: 0, requires: { hall: 1 } });
    });
    expect(errors).toContain('building "hall" level 3: requires itself');
  });

  it("lets a faction building require a building every faction has, but not the reverse", () => {
    // den (grove) requires hall (any faction): fine, as in minimal().
    expect(validateContent(minimal()).errors).toEqual([]);
    const errors = errorsAfter((raw) => {
      at(at(raw.buildings, 0).levels, 1).requires = { den: 1 };
    });
    expect(errors).toContain('building "hall" level 2: requires "den" of another faction');
  });

  it("allows a creature exactly at its rarity budget and rejects one point over", () => {
    // sprite: 50 hp → 5, attack 4, defense 2, speed 5, thorns 3 = 19; common budget 20.
    expect(
      errorsAfter((raw) => {
        at(raw.creatures, 0).stats.defense = 3;
      }),
    ).toEqual([]);
    expect(
      errorsAfter((raw) => {
        at(raw.creatures, 0).stats.defense = 4;
      }),
    ).toEqual(['creature "sprite": costs 21 points, common budget is 20']);
  });

  it("counts a bigger budget for a rarer creature", () => {
    const errors = errorsAfter((raw) => {
      const sprite = at(raw.creatures, 0);
      sprite.rarity = "rare";
      sprite.stats.defense = 9; // 26 points, rare budget 26
    });
    expect(errors).toEqual([]);
  });
});

describe("creatureCost", () => {
  const thorns = minimal().abilities as Ability[];
  const abilities = new Map(thorns.map((a) => [a.id, a]));
  const sprite = creatureSchema.parse(at(minimal().creatures, 0));

  it("is one point per 10 hp, per attack, defense and speed point, plus ability costs", () => {
    expect(creatureCost(sprite, abilities)).toBe(5 + 4 + 2 + 5 + 3);
  });

  it("counts an unknown ability as free (validateContent reports it separately)", () => {
    const creature: Creature = { ...sprite, abilities: ["thorns", "ghost"] };
    expect(creatureCost(creature, abilities)).toBe(19);
  });

  it("does not count the hero ability", () => {
    const creature: Creature = { ...sprite, heroAbility: "thorns" };
    expect(creatureCost(creature, abilities)).toBe(19);
  });
});

describe("requirementCycle", () => {
  const building = (id: string, ...levels: Array<Record<string, number>>): Building => ({
    id,
    name: id,
    description: id,
    levels: levels.map((requires) => ({
      cost: {},
      minutes: 0,
      requires,
      income: {},
      storage: {},
      recruits: 0,
      healing: 0,
      exchangeRate: 0,
    })),
    unlocks: [],
  });

  it("is null for no buildings and for a chain without a circle", () => {
    expect(requirementCycle([])).toBeNull();
    expect(
      requirementCycle([building("a", {}), building("b", { a: 1 }), building("c", { a: 1 }, { b: 1 })]),
    ).toBeNull();
  });

  it("is null when two buildings require the same one (a diamond is not a circle)", () => {
    const buildings = [
      building("a", {}),
      building("b", { a: 1 }),
      building("c", { a: 1 }),
      building("d", { b: 1, c: 1 }),
    ];
    expect(requirementCycle(buildings)).toBeNull();
  });

  it("returns only the circle, not the path that led into it", () => {
    const buildings = [
      building("x", { b: 1 }),
      building("a", {}),
      building("b", { a: 1 }, { d: 1 }),
      building("c", { b: 1 }),
      building("d", { c: 1 }),
    ];
    expect(requirementCycle(buildings)).toEqual(["b", "d", "c", "b"]);
  });

  it("finds a requirement on a higher level, not only the first", () => {
    const buildings = [building("a", {}, { b: 2 }), building("b", { a: 1 })];
    expect(requirementCycle(buildings)).toEqual(["a", "b", "a"]);
  });

  it("finds a building that requires itself", () => {
    expect(requirementCycle([building("a", { a: 1 })])).toEqual(["a", "a"]);
  });

  it("ignores requirements on buildings that do not exist", () => {
    expect(requirementCycle([building("a", { ghost: 1 })])).toBeNull();
  });
});
