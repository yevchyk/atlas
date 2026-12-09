import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  cardsConfigSchema,
  healWounds,
  levelFromXp,
  maxCardLevel,
  permanentStackSize,
  squadProblems,
  squadSizeFor,
} from "./cards";
import { rarityIds } from "./schemas";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = cardsConfigSchema.parse(JSON.parse(readFileSync(resolve(repoRoot, "content/cards.json"), "utf8")));

describe("content/cards.json", () => {
  it("gives a starter set that is also placed in the first squad", () => {
    expect(config.starter.map((c) => c.creature).sort()).toEqual(config.starterFormation.map((c) => c.creature).sort());
    expect(config.starter.length).toBeLessThanOrEqual(squadSizeFor(1, config));
  });
});

describe("healing", () => {
  const HOUR = 3_600_000;

  it("prices a wounded creature of every rarity", () => {
    for (const rarity of rarityIds) {
      expect(Object.keys(config.healing.costPerCreature[rarity] ?? {}).length).toBeGreaterThan(0);
    }
  });

  it("brings creatures back one by one, keeping a half-healed one's progress", () => {
    expect(healWounds(3, 0, 1, 0)).toEqual({ wounded: 3, since: 0, healedAt: 3 * HOUR });
    const later = healWounds(3, 0, 1, 1.5 * HOUR);
    expect(later).toEqual({ wounded: 2, since: HOUR, healedAt: 3 * HOUR });
    // Reading again from the saved moment gives the same as reading once.
    expect(healWounds(later.wounded, later.since, 1, 2.5 * HOUR)).toEqual(healWounds(3, 0, 1, 2.5 * HOUR));
    expect(healWounds(3, 0, 1, 10 * HOUR)).toEqual({ wounded: 0, since: 10 * HOUR, healedAt: null });
  });

  it("does not heal without a rate and has nothing to heal without wounds", () => {
    expect(healWounds(2, 0, 0, 100 * HOUR)).toEqual({ wounded: 2, since: 0, healedAt: null });
    expect(healWounds(0, 0, 1, HOUR)).toEqual({ wounded: 0, since: HOUR, healedAt: null });
  });
});

describe("levels", () => {
  it("grow with XP and stop at the maximum", () => {
    expect(levelFromXp(0, config)).toBe(1);
    expect(levelFromXp(99, config)).toBe(1);
    expect(levelFromXp(100, config)).toBe(2);
    expect(levelFromXp(349, config)).toBe(2);
    expect(levelFromXp(350, config)).toBe(3);
    expect(levelFromXp(10_000_000, config)).toBe(maxCardLevel(config));
  });

  it("make permanent stacks bigger", () => {
    expect(permanentStackSize(1, config)).toBe(3);
    expect(permanentStackSize(5, config)).toBe(7);
  });
});

describe("squads", () => {
  it("grow with the player's level", () => {
    expect(squadSizeFor(1, config)).toBe(3);
    expect(squadSizeFor(3, config)).toBe(4);
    expect(squadSizeFor(99, config)).toBe(6);
  });

  it("refuse broken layouts", () => {
    const ok = [
      { cardId: "a", row: "front" as const, slot: 0 },
      { cardId: "b", row: "back" as const, slot: 0 },
    ];
    expect(squadProblems(ok, 3)).toEqual([]);
    expect(squadProblems([], 3)).toHaveLength(1);
    expect(
      squadProblems([...ok, { cardId: "c", row: "front", slot: 1 }, { cardId: "d", row: "front", slot: 2 }], 3),
    ).toHaveLength(1);
    expect(squadProblems([...ok, { cardId: "a", row: "front", slot: 1 }], 3)).toHaveLength(1);
    expect(squadProblems([...ok, { cardId: "c", row: "front", slot: 0 }], 3)).toHaveLength(1);
    expect(squadProblems([{ cardId: "a", row: "front", slot: 3 }], 3)).toHaveLength(1);
  });
});
