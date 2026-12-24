import type { FieldMap, FieldScenario } from "@atlas/shared";
import { nearestFree, prepareField, solid } from "./grid";
import { ahead, distance, type Point } from "./math";

type Squads = FieldScenario["defender"]["squads"];

/** How far from the road those who hide stand, farthest first, and how near to the enemy nobody may start. */
const ASIDE = [7500, 6500, 5500, 4500];
const LEAST = 5000;
/** Of one squad, with room to turn. */
const ROOM = 1500;

/**
 * An ambush: every second squad of the defenders waits at the sides of the road the attackers come by, one on the
 * right, the next one on the left. Where there is no room for that they stand with the others.
 */
export function ambush(map: FieldMap, squads: Squads): Squads {
  const grid = prepareField(map);
  const { attacker, defender } = map.zones;
  const middle: Point = {
    x: Math.trunc((attacker.x + defender.x) / 2),
    y: Math.trunc((attacker.y + defender.y) / 2),
  };
  const right = (attacker.facing + 4) % 16;
  const taken: Point[] = [];
  const spotFor = (side: 1 | -1): Point | null => {
    for (const far of ASIDE) {
      const p = nearestFree(
        grid,
        ahead(middle, right, side * far),
        (c) => !solid(grid, c) && (grid.room[c] as number) > 1,
        8,
      );
      const free = p && [attacker, defender].every((z) => distance(p, z) >= LEAST);
      if (free && taken.every((t) => distance(t, p) >= ROOM)) return p;
    }
    return null;
  };
  let hidden = 0;
  return squads.map((squad, i) => {
    if (i % 2 === 0) return squad;
    const side = hidden % 2 === 0 ? 1 : -1;
    const spot = spotFor(side) ?? spotFor(side === 1 ? -1 : 1);
    if (!spot) return squad;
    hidden++;
    taken.push(spot);
    return { ...squad, at: { ...spot, dir: (attacker.facing + (side === 1 ? 12 : 4)) % 16 } };
  });
}
