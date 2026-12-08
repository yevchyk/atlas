import type { BattleInput, UnitInput } from "./types";

/** A plain stack for tests; override what matters. */
export function unit(id: string, overrides: Partial<UnitInput> = {}): UnitInput {
  return {
    id,
    creatureId: "test-creature",
    name: id,
    count: 5,
    stats: { hp: 40, attack: 5, defense: 3, speed: 4 },
    attackKind: "melee",
    element: "earth",
    faction: "test",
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
