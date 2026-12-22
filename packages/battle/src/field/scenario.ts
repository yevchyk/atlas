import type { FieldMap, FieldScenario } from "@atlas/shared";
import { type FieldGrid, prepareField } from "./grid";
import { createFieldBattle } from "./setup";
import type { FieldBattle, FieldContext } from "./types";

/**
 * The field of a scenario: the map, its own zones, and the keep of the castle. Real houses that would stand
 * inside the keep give way to it; nothing else on the map changes.
 */
export function scenarioMap(map: FieldMap, scenario: FieldScenario): FieldMap {
  const { castle } = scenario;
  const zones = scenario.zones ?? map.zones;
  if (!castle) return { ...map, zones };
  const half = Math.trunc(castle.size / 2);
  const near = (outline: readonly number[]) => {
    for (let i = 0; i + 1 < outline.length; i += 2) {
      const [x, y] = [outline[i] as number, outline[i + 1] as number];
      if (Math.abs(x - castle.x) < half + 400 && Math.abs(y - castle.y) < half + 400) return true;
    }
    return false;
  };
  const { x, y } = castle;
  const keep = [x - half, y - half, x + half, y - half, x + half, y + half, x - half, y + half];
  return {
    ...map,
    zones,
    buildings: [...map.buildings.filter((b) => !near(b.outline)), { outline: keep, height: 160, kind: "castle" }],
  };
}

/** Sets up a battle from a scenario. The grid is made here because the keep changes it. */
export function startScenario(
  map: FieldMap,
  scenario: FieldScenario,
  context: FieldContext,
  id: string,
  seed: number,
): { battle: FieldBattle; grid: FieldGrid } {
  const grid = prepareField(scenarioMap(map, scenario));
  const squads = (list: FieldScenario["attacker"]["squads"]) =>
    list.map(({ troop, count, temporary, hero, at }) => ({
      troop,
      ...(count === undefined ? {} : { count }),
      ...(temporary === undefined ? {} : { temporary }),
      ...(hero === undefined ? {} : { hero }),
      ...(at === undefined
        ? {}
        : { at: at.dir === undefined ? { x: at.x, y: at.y } : { x: at.x, y: at.y, dir: at.dir } }),
    }));
  const battle = createFieldBattle(
    {
      id,
      seed,
      format: scenario.format,
      attacker: { doctrine: scenario.attacker.doctrine, squads: squads(scenario.attacker.squads) },
      defender: { doctrine: scenario.defender.doctrine, squads: squads(scenario.defender.squads) },
      structures: scenario.structures.map(({ kind, side, a, b }) => (b ? { kind, side, a, b } : { kind, side, a })),
    },
    grid,
    context,
  );
  return { battle, grid };
}
