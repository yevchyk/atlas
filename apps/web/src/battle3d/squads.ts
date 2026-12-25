import type { Army, BandView, Troop } from "@atlas/shared";
import { troopWorth } from "@atlas/shared";

export interface OwnSquad {
  troop: string;
  count: number;
  /** Id of a squad with a name; fighters over its own number are recruits from home. */
  band?: string;
}

export const mostSquads = 12;

/** Nameless fighters who are at home and in none of the chosen squads. */
export function leftAtHome(army: Army, squads: readonly OwnSquad[], bands: readonly BandView[] = []): Army {
  const left = { ...army };
  for (const s of squads) {
    const own = bands.find((b) => b.id === s.band)?.count ?? 0;
    left[s.troop] = Math.max(0, (left[s.troop] ?? 0) - Math.max(0, s.count - own));
  }
  return left;
}

/** A band ready for a battle: recruits of its kind fill it up while there are any. */
export function filled(band: BandView, left: Army, troops: Record<string, Troop>): OwnSquad {
  const room = Math.max(0, (troops[band.troop]?.count ?? band.count) - band.count);
  return { troop: band.troop, band: band.id, count: band.count + Math.min(room, left[band.troop] ?? 0) };
}

/** The strongest part of an army that is still no stronger than `worth`, in the same order. */
export function within(squads: readonly OwnSquad[], troops: Record<string, Troop>, worth: number): OwnSquad[] {
  let left = worth;
  const chosen = squads.filter((s) => {
    const troop = troops[s.troop];
    const cost = troop ? troopWorth(troop, s.count) : Number.POSITIVE_INFINITY;
    if (cost > left) return false;
    left -= cost;
    return true;
  });
  return chosen;
}

/**
 * Everybody who can be sent, squad by squad, the strongest first: full squads, then small remainders. Squads with
 * a name take recruits before anybody else and are worth more than their number.
 */
export function everybody(army: Army, troops: Record<string, Troop>, bands: readonly BandView[] = []): OwnSquad[] {
  const named: Array<OwnSquad & { worth: number }> = [];
  for (const band of bands) {
    const troop = troops[band.troop];
    if (!troop || band.battleId !== null || band.count === 0) continue;
    const squad = filled(band, leftAtHome(army, named, bands), troops);
    named.push({ ...squad, worth: troopWorth(troop, squad.count) * 1.2 });
  }
  const nameless = Object.entries(leftAtHome(army, named, bands)).flatMap(([id, n]) => {
    const troop = troops[id];
    if (!troop) return [];
    const squads: Array<OwnSquad & { worth: number }> = [];
    for (let left = n; left > 0; left -= troop.count) {
      const count = Math.min(left, troop.count);
      squads.push({ troop: id, count, worth: troopWorth(troop, count) });
    }
    return squads;
  });
  return [...named, ...nameless]
    .sort((a, b) => b.worth - a.worth || a.troop.localeCompare(b.troop))
    .map(({ worth: _, ...squad }) => squad);
}

/** Less than this share of a full squad is a handful, percent. */
const handful = 35;

/**
 * The strongest army that can be sent at once. A handful waits at home until the player asks for it: on a field a
 * few fighters who have only just come would die first. A very small army goes as it is.
 */
export function strongest(army: Army, troops: Record<string, Troop>, bands: readonly BandView[] = []): OwnSquad[] {
  const all = everybody(army, troops, bands);
  const firm = all.filter((s) => s.count * 100 >= (troops[s.troop]?.count ?? 0) * handful);
  return (firm.length > 2 ? firm : all).slice(0, mostSquads);
}

/**
 * All squads in their places, with a mark on the chosen ones: a place never moves while others are called or left.
 * Two squads may be just alike, so one that was chosen here is known by itself, any other by its kind and number.
 * Chosen squads that cannot be found at home any more come last.
 */
export function places(
  all: readonly OwnSquad[],
  chosen: readonly OwnSquad[],
): Array<{ key: string; squad: OwnSquad; on: boolean }> {
  const seats = all.map((squad) => ({ squad, on: false }));
  const alike = (a: OwnSquad, b: OwnSquad) => a.troop === b.troop && a.band === b.band;
  const take = (fits: (at: OwnSquad, s: OwnSquad) => boolean) => (s: OwnSquad) => {
    const seat = seats.find((x) => !x.on && fits(x.squad, s));
    if (!seat) return true;
    seat.on = true;
    if (seat.squad.count !== s.count) seat.squad = s;
    return false;
  };
  const rest = chosen
    .filter(take((a, b) => a === b))
    .filter(take((a, b) => alike(a, b) && a.count === b.count))
    .filter(take(alike));
  const nth = new Map<string, number>();
  return [...seats, ...rest.map((squad) => ({ squad, on: true }))].map((seat) => {
    const id = seat.squad.band ?? seat.squad.troop;
    const k = nth.get(id) ?? 0;
    nth.set(id, k + 1);
    return { key: `${id}-${k}`, ...seat };
  });
}
