import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { battleLimit, heroConfigSchema, heroLevelFromXp, heroName } from "./heroes";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = heroConfigSchema.parse(JSON.parse(readFileSync(resolve(repoRoot, "content/heroes.json"), "utf8")));

describe("heroes", () => {
  it("have a name of their own, always the same one for the same card", () => {
    const names = [
      ["Гнат", "Панас", "Тиміш"],
      ["Сокіл", "Кремінь", "Влучний"],
    ] as const;
    expect(heroName(names, "a card")).toBe(heroName(names, "a card"));
    const many = new Set(Array.from({ length: 200 }, (_, i) => heroName(names, `card ${i}`)));
    expect(many.size).toBe(9);
    expect([...many].every((n) => /^(Гнат|Панас|Тиміш) (Сокіл|Кремінь|Влучний)$/.test(n))).toBe(true);
  });

  it("level up with XP and stop at the top", () => {
    expect(heroLevelFromXp(0, config)).toBe(1);
    expect(heroLevelFromXp(149, config)).toBe(1);
    expect(heroLevelFromXp(150, config)).toBe(2);
    expect(heroLevelFromXp(1_000_000, config)).toBe(config.levels.xpToNext.length + 1);
  });

  it("allow one battle per hero, at least the no-hero number", () => {
    expect(battleLimit(0, config)).toBe(1);
    expect(battleLimit(1, config)).toBe(1);
    expect(battleLimit(3, config)).toBe(3);
    expect(battleLimit(0, { battlesWithoutHero: 2 })).toBe(2);
  });
});
