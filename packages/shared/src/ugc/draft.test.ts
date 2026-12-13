import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Ability, abilitySchema } from "../content/schemas";
import { type CreatureDraft, checkDraft, draftCost, ugcRulesSchema } from "./draft";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/${path}`, import.meta.url), "utf8"));
const rules = ugcRulesSchema.parse(read("ugc/rules.json"));
const abilities = new Map(
  (read("abilities.json") as unknown[]).map((a) => abilitySchema.parse(a) as Ability).map((a) => [a.id, a]),
);
const factionIds = new Set((read("factions.json") as { id: string }[]).map((f) => f.id));
const context = { abilities, factionIds, rules };

const valid: CreatureDraft = {
  name: "Дністровий рак-вартовий",
  lore: "Живе під кручами Дністра й стереже броди від чужинців.",
  faction: "grove-wardens",
  element: "water",
  role: "tank",
  attack: "melee",
  rarity: "common",
  stats: { hp: 60, attack: 3, defense: 4, speed: 2 },
  abilities: ["shield-wall"],
};

describe("checkDraft", () => {
  it("accepts a valid draft and counts the budget like the content validator", () => {
    const check = checkDraft(valid, context);
    expect(check.problems).toEqual([]);
    expect(check.cost).toBe(6 + 3 + 4 + 2 + 4);
    expect(check.budget).toBe(20);
    expect(check.complete).not.toBeNull();
    expect(draftCost(check.complete as NonNullable<typeof check.complete>, abilities)).toBe(check.cost);
  });

  it("refuses a draft over the budget", () => {
    const check = checkDraft({ ...valid, stats: { hp: 100, attack: 5, defense: 5, speed: 3 } }, context);
    expect(check.cost).toBe(27);
    expect(check.problems).toContainEqual({ field: "stats", message: expect.stringContaining("Перевищено бюджет") });
    expect(check.complete).toBeNull();
  });

  it("keeps legendary for place spirits", () => {
    const check = checkDraft({ ...valid, rarity: "legendary" }, context);
    expect(check.problems.map((p) => p.field)).toContain("rarity");
  });

  it("refuses unknown and repeated abilities and too many of them", () => {
    expect(checkDraft({ ...valid, abilities: ["fireball"] }, context).problems[0]?.message).toContain("fireball");
    expect(checkDraft({ ...valid, abilities: ["rally", "rally"] }, context).problems.map((p) => p.field)).toContain(
      "abilities",
    );
    expect(checkDraft({ ...valid, abilities: [] }, context).problems.map((p) => p.field)).toContain("abilities");
  });

  it("says what is missing in an empty draft", () => {
    const fields = checkDraft({}, context).problems.map((p) => p.field);
    for (const field of ["name", "lore", "faction", "element", "role", "attack", "rarity", "stats", "abilities"]) {
      expect(fields).toContain(field);
    }
  });

  it("refuses stats outside the creature limits and an unknown faction", () => {
    const fields = checkDraft(
      { ...valid, faction: "nowhere", stats: { hp: 65, attack: 1, defense: 1, speed: 1 } },
      context,
    ).problems.map((p) => p.field);
    expect(fields).toEqual(expect.arrayContaining(["faction", "stats"]));
  });

  it("trims the name and lore and refuses blank ones", () => {
    expect(checkDraft({ ...valid, name: "   " }, context).problems[0]?.field).toBe("name");
    expect(checkDraft({ ...valid, name: "  Рак  " }, context).complete?.name).toBe("Рак");
  });
});

describe("ugc rules", () => {
  it("never let players create legendary cards and keep a sane art window", () => {
    expect(rules.allowedRarities).not.toContain("legendary");
    expect(rules.art.minSide).toBeLessThan(rules.art.maxSide);
  });
});
