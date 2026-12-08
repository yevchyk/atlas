import { type Ability, createRng } from "@atlas/shared";
import type { AttackKind, BattleInput, UnitInput } from "./types";

/**
 * A plain stack for tests; override what matters. Each stack gets its own faction so that no faction
 * synergy kicks in unless a test asks for it.
 */
export function unit(id: string, overrides: Partial<UnitInput> = {}): UnitInput {
  return {
    id,
    creatureId: "test-creature",
    name: id,
    count: 5,
    stats: { hp: 40, attack: 5, defense: 3, speed: 4 },
    attackKind: "melee",
    element: "earth",
    faction: `faction-${id}`,
    role: "melee",
    abilities: [],
    temporary: false,
    row: "front",
    slot: 0,
    ...overrides,
  };
}

/** Two small sides with a mix of speeds, including ties. */
export function sampleBattle(): BattleInput {
  return {
    sides: {
      a: {
        name: "Вартові",
        units: [
          unit("a-tank", { stats: { hp: 60, attack: 3, defense: 5, speed: 2 }, slot: 0 }),
          unit("a-gunner", {
            attackKind: "ranged",
            row: "back",
            slot: 1,
            stats: { hp: 40, attack: 6, defense: 2, speed: 4 },
          }),
          unit("a-healer", { row: "back", slot: 2, stats: { hp: 40, attack: 3, defense: 2, speed: 5 } }),
        ],
      },
      b: {
        name: "Гільдія",
        units: [
          unit("b-brute", { stats: { hp: 50, attack: 6, defense: 3, speed: 4 }, slot: 1 }),
          unit("b-scout", { row: "back", slot: 0, stats: { hp: 30, attack: 4, defense: 1, speed: 5 } }),
        ],
      },
    },
  };
}

/** A random but valid line-up: up to 3+3 stacks, mixed kinds and abilities. */
export function randomSquad(prefix: string, seed: number, library: readonly Ability[]): UnitInput[] {
  const rng = createRng(seed);
  const kinds: AttackKind[] = ["melee", "ranged", "magic-area", "piercing", "assassin"];
  const squad: UnitInput[] = [];
  for (const row of ["front", "back"] as const) {
    for (let slot = 0; slot < 3; slot++) {
      if (squad.length > 0 && rng.chance(0.35)) continue;
      const ability = library[rng.int(0, library.length - 1)] as Ability;
      squad.push(
        unit(`${prefix}-${row}-${slot}`, {
          row,
          slot,
          count: rng.int(2, 8),
          attackKind: kinds[rng.int(0, kinds.length - 1)] as AttackKind,
          abilities: rng.chance(0.6) ? [ability.id] : [],
          temporary: rng.chance(0.3),
          stats: { hp: rng.int(20, 70), attack: rng.int(2, 9), defense: rng.int(0, 6), speed: rng.int(1, 6) },
        }),
      );
    }
  }
  return squad;
}
