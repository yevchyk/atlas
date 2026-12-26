import { type Army, type ArmyView, CASTLE, type SlotSquad, squadsOnField, type Troop, troopWorth } from "@atlas/shared";

/** A squad as it goes to a field. */
export type OwnSquad = SlotSquad;

/** With so many different squads there is something to lead. */
const VARIED = 3;
/** The least part of a squad that may go without the rest of it, percent. */
const PART = 50;

/**
 * A part of an army about as strong as `worth` and never stronger than `most`: three squads of different kinds when
 * that can be done at all, though one of them may have to leave some fighters at home; then whoever else fits. In
 * the same order.
 */
export function within(
  squads: readonly OwnSquad[],
  troops: Record<string, Troop>,
  worth: number,
  most = worth,
): OwnSquad[] {
  const cost = (s: OwnSquad) => {
    const troop = troops[s.troop];
    return troop ? troopWorth(troop, s.count) : Number.POSITIVE_INFINITY;
  };
  const total = (list: readonly OwnSquad[]) => list.reduce((sum, s) => sum + cost(s), 0);
  const kindOf = (s: OwnSquad) => troops[s.troop]?.class;
  /** The strongest squad of every kind. */
  const heads = squads.filter((s, i) => squads.findIndex((x) => kindOf(x) === kindOf(s)) === i).slice(0, 10);

  /** These squads, whole or with one of them cut down to fit; `home` is the part of it that stays. */
  type Pick = { list: Map<OwnSquad, OwnSquad>; home: number };
  const picks = (list: readonly OwnSquad[]): Pick[] => {
    const whole: Pick = { list: new Map(list.map((s) => [s, s])), home: 0 };
    const over = total(list) - worth;
    if (over <= 0) return [whole];
    const cut = list.flatMap((s): Pick[] => {
      // A squad with a name goes with everybody in it.
      if (s.band) return [];
      // Worth grows slower than the number of fighters does.
      const fits = Math.floor(s.count * Math.max(0, 1 - over / cost(s)) ** (4 / 3));
      const count = Math.max(fits, Math.ceil((s.count * PART) / 100));
      return [{ list: new Map(whole.list).set(s, { ...s, count }), home: 1 - count / s.count }];
    });
    return [whole, ...cut].filter((p) => total([...p.list.values()]) <= most);
  };
  const varied = (p: Pick) => Math.min(VARIED, p.list.size);
  /** How far from a match for them, in steps of a twentieth: closer than that is all the same. */
  const off = (p: Pick) => Math.round((20 * Math.abs(total([...p.list.values()]) - worth)) / worth);
  let best: Pick = { list: new Map(), home: 0 };
  for (let mask = 1; mask < 1 << heads.length; mask++) {
    for (const p of picks(heads.filter((_, i) => mask & (1 << i)))) {
      const better = varied(p) - varied(best) || off(best) - off(p) || best.home - p.home;
      if (better > 0) best = p;
    }
  }
  let left = worth - total([...best.list.values()]);
  for (const s of squads) {
    if (best.list.has(s) || cost(s) > left) continue;
    left -= cost(s);
    best.list.set(s, s);
  }
  return squads.flatMap((s) => best.list.get(s) ?? []);
}

/** The strongest first; a squad with a name is worth more than its number. */
function ranked(squads: readonly OwnSquad[], troops: Record<string, Troop>): OwnSquad[] {
  const worth = (s: OwnSquad) => {
    const troop = troops[s.troop];
    return troop ? troopWorth(troop, s.count) * (s.band ? 1.2 : 1) : 0;
  };
  return squads
    .filter((s) => troops[s.troop] && s.count > 0)
    .sort((a, b) => worth(b) - worth(a) || a.troop.localeCompare(b.troop));
}

/** An army squad by squad, the strongest first: full squads, then small remainders. */
export const everybody = (army: Army, troops: Record<string, Troop>): OwnSquad[] =>
  ranked(
    squadsOnField(
      Object.entries(army).map(([troop, count]) => ({ troop, count })),
      troops,
    ),
    troops,
  );

/** Less than this share of a full squad is a handful, percent. */
const handful = 35;

/**
 * The strongest of them that can be sent at once. A handful waits at home until the player asks for it: on a field a
 * few fighters who have only just come would die first. A very small army goes as it is.
 */
export function strongest(squads: readonly OwnSquad[], troops: Record<string, Troop>, most: number): OwnSquad[] {
  const firm = squads.filter((s) => s.count * 100 >= (troops[s.troop]?.count ?? 0) * handful);
  return (firm.length > 2 ? firm : squads).slice(0, most);
}

/** Who may go to a battle with a hero. */
export interface March {
  /** The squads of the hero. */
  own: OwnSquad[];
  /** Those who may be handed over just before: of the castle and of heroes who are recovering. */
  lent: OwnSquad[];
  /** How many the hero has places for. */
  most: number;
}

/** When nobody can lead, everybody at home may go. */
export function marchOf(
  army: Pick<ArmyView, "holders" | "leaders">,
  leader: string | null,
  troops: Record<string, Troop>,
): March {
  const { holders, leaders } = army;
  const here = (ids: readonly string[]) =>
    ranked(
      squadsOnField(
        holders.filter((h) => ids.includes(h.id)).flatMap((h) => h.here),
        troops,
      ),
      troops,
    );
  const resting = leaders.filter((l) => l.outUntil !== null).map((l) => l.id);
  const home = holders.filter((h) => h.id === CASTLE || h.away.length === 0).map((h) => h.id);
  const lenders = leader === null ? home : [CASTLE, ...resting].filter((id) => id !== leader);
  return {
    own: leader === null ? [] : here([leader]),
    lent: here(lenders),
    most: holders.find((h) => h.id === (leader ?? leaders[0]?.id))?.most ?? 0,
  };
}

/** Who goes if the player says nothing: the army of the hero, or the best of the others when there is none. */
export const usualMarch = ({ own, lent, most }: March, troops: Record<string, Troop>): OwnSquad[] =>
  strongest(own.length > 0 ? own : lent, troops, most);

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
