import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { battleLimit, heroConfigSchema, heroLevelFromXp } from "./heroes";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = heroConfigSchema.parse(JSON.parse(readFileSync(resolve(repoRoot, "content/heroes.json"), "utf8")));

describe("heroes", () => {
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
