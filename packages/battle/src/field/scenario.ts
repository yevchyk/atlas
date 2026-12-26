import type { FieldMap, FieldScenario, PlayerNation } from "@atlas/shared";
import { type FieldGrid, prepareField } from "./grid";
import { createFieldBattle } from "./setup";
import type { FieldBattle, FieldContext, FieldSide } from "./types";

/**
 * The field of a scenario: the map, its own zones, and the keep of the castle. Real houses that would stand
 * inside the keep give way to it; nothing else on the map changes.
 */
export function scenarioMap(map: FieldMap, scenario: Pick<FieldScenario, "castle" | "zones">): FieldMap {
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

/**
 * A ready battle for somebody who comes with an army of their own: it is their name on their side, and the words
 * speak of the ground only. Nobody meets their own nation there: the army that the scenario lends to its player
 * stands up against them instead.
 */
export function visited(scenario: FieldScenario, nation: string): FieldScenario {
  const { player } = scenario;
  const foe: FieldSide = player === "attacker" ? "defender" : "attacker";
  const [lent, enemy] = [scenario[player], scenario[foe]];
  const against =
    enemy.name === nation
      ? { ...enemy, name: lent.name, squads: lent.squads.map(({ at: _, ...squad }) => squad) }
      : enemy;
  return { ...scenario, about: scenario.ground ?? scenario.about, [player]: { ...lent, name: nation }, [foe]: against };
}

/**
 * A ready battle on the streets by the player's own castle: they stand before it and the enemy comes from the edge of
 * the field. It is an exercise, so the castle only looks on.
 */
export function atHome(
  scenario: FieldScenario,
  map: FieldMap,
  { castle, zones }: { castle: { x: number; y: number; size: number }; zones: FieldMap["zones"] },
  owner: { nation: PlayerNation; hall: number },
): FieldScenario {
  return { ...scenario, map: map.id, castle: { ...castle, ...owner, aside: true }, zones };
}

/** Whether somebody's walls or keep are fought for; a castle that only stands beside the field is no siege. */
export const isSiege = ({ castle, structures = [] }: Partial<Pick<FieldScenario, "castle" | "structures">>): boolean =>
  (castle !== undefined && !castle.aside) || structures.length > 0;

/** What a player may know about a scenario before the battle: names and the ground, not the enemy's plans. */
export type FieldStage = Pick<FieldScenario, "id" | "name" | "about" | "player" | "castle" | "zones"> &
  Record<FieldSide, { name: string }>;

export const stageOf = (s: FieldScenario): FieldStage => ({
  id: s.id,
  name: s.name,
  about: s.about,
  player: s.player,
  ...(s.castle ? { castle: s.castle } : {}),
  ...(s.zones ? { zones: s.zones } : {}),
  attacker: { name: s.attacker.name },
  defender: { name: s.defender.name },
});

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
    list.map(({ troop, count, temporary, hero, band, at }) => ({
      troop,
      ...(count === undefined ? {} : { count }),
      ...(temporary === undefined ? {} : { temporary }),
      ...(hero === undefined ? {} : { hero }),
      ...(band === undefined ? {} : { band }),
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
      siege: isSiege(scenario),
      ...(scenario.castle && !scenario.castle.aside ? { castle: scenario.castle } : {}),
      structures: scenario.structures.map(({ kind, side, a, b }) => (b ? { kind, side, a, b } : { kind, side, a })),
    },
    grid,
    context,
  );
  return { battle, grid };
}
