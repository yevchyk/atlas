import { type BattleInput, unitFromCreature } from "@atlas/battle";
import type { Ability, Creature } from "@atlas/shared";
import abilitiesJson from "../../../../content/abilities.json";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";

/** The ability library from content, for battles run on the client (Lab, replays). */
export const abilityLibrary = abilitiesJson as Ability[];
export const abilityName = (id: string) => abilityLibrary.find((a) => a.id === id)?.name ?? id;

const creatures = {
  sentinel: mossSentinel as Creature,
  gunner: cogGunner as Creature,
  healer: willowHealer as Creature,
};

/** Two fixed squads made of the content creatures: the Lab's test battle. */
export function sampleBattleInput(context: BattleInput["context"] = {}): BattleInput {
  return {
    context,
    sides: {
      a: {
        name: "Вартові гаю",
        hero: {
          id: "hero-a",
          name: "Капітан Мох",
          creatureId: "moss-sentinel",
          level: 2,
          bonus: { attack: 0.06, defense: 0.03 },
          ability: "rally",
        },
        units: [
          unitFromCreature(creatures.sentinel, { id: "a1", count: 6, row: "front", slot: 1 }),
          unitFromCreature(creatures.healer, { id: "a2", count: 4, row: "back", slot: 0 }),
          unitFromCreature(creatures.gunner, { id: "a3", count: 3, row: "back", slot: 2 }),
        ],
      },
      b: {
        name: "Залізна гільдія",
        units: [
          unitFromCreature(creatures.sentinel, { id: "b1", count: 5, row: "front", slot: 0 }),
          unitFromCreature(creatures.gunner, { id: "b2", count: 5, row: "back", slot: 1, temporary: true }),
        ],
      },
    },
  };
}
