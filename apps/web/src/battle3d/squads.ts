import type { Army, Troop } from "@atlas/shared";
import { troopWorth } from "@atlas/shared";

export interface OwnSquad {
  troop: string;
  count: number;
}

export const mostSquads = 12;

/** Fighters who are at home and in none of the chosen squads. */
export function leftAtHome(army: Army, squads: readonly OwnSquad[]): Army {
  const left = { ...army };
  for (const s of squads) left[s.troop] = Math.max(0, (left[s.troop] ?? 0) - s.count);
  return left;
}

/** The strongest army that can be sent: full squads first, small remainders only while there is room. */
export function strongest(army: Army, troops: Record<string, Troop>): OwnSquad[] {
  const all = Object.entries(army).flatMap(([id, n]) => {
    const troop = troops[id];
    if (!troop) return [];
    const squads: Array<OwnSquad & { worth: number }> = [];
    for (let left = n; left > 0; left -= troop.count) {
      const count = Math.min(left, troop.count);
      squads.push({ troop: id, count, worth: troopWorth(troop, count) });
    }
    return squads;
  });
  return all
    .sort((a, b) => b.worth - a.worth || a.troop.localeCompare(b.troop))
    .slice(0, mostSquads)
    .map(({ troop, count }) => ({ troop, count }));
}
