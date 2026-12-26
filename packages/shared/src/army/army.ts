import type { FieldScenario, Troop } from "../content/field";

/** Fighters a player has at home, by troop id. Those who are at a battle are not here. */
export type Army = Record<string, number>;

export function addToArmy(army: Army, more: Army): Army {
  const next = { ...army };
  for (const [troop, n] of Object.entries(more)) if (n > 0) next[troop] = (next[troop] ?? 0) + n;
  return next;
}

/** Those who go alone are one of a kind: a second one has nowhere to come from, and is not kept. */
export function oneOfEach(army: Army, troops: Record<string, Pick<Troop, "lone">>): Army {
  return Object.fromEntries(Object.entries(army).map(([id, n]) => [id, troops[id]?.lone ? Math.min(1, n) : n]));
}

/** Null when somebody is missing: an army never goes below zero. */
export function takeFromArmy(army: Army, less: Army): Army | null {
  const next = { ...army };
  for (const [troop, n] of Object.entries(less)) {
    const left = (next[troop] ?? 0) - n;
    if (left < 0) return null;
    if (left === 0) delete next[troop];
    else next[troop] = left;
  }
  return next;
}

/**
 * What so many fighters are worth, in points (see points.ts): enough to pick an enemy of the right size, too rough
 * to foretell a battle. Half a squad is worth more than half of the points: the front is as wide.
 */
export function troopWorth(troop: Pick<Troop, "points" | "count">, count = troop.count): number {
  return troop.points * (count / troop.count) ** 0.75;
}

type Squads = FieldScenario["attacker"]["squads"];

/**
 * An enemy as strong as `worth`: the squads of a scenario one after another, again from the first when they run
 * out, the last one smaller than usual. At least two squads and never more than `most`.
 */
export function enemyOfWorth(
  squads: Squads,
  troops: Record<string, Troop>,
  worth: number,
  { least = 2, most = 12 }: { least?: number; most?: number } = {},
): Squads {
  const chosen: Squads = [];
  let need = worth;
  for (let i = 0; i < most * 3 && chosen.length < most; i++) {
    if (need <= 0 && chosen.length >= least) break;
    const squad = squads[i % squads.length];
    const troop = squad && troops[squad.troop];
    if (!squad || !troop) continue;
    // Whoever is one of a kind is not met twice in one army.
    if (troop.lone && chosen.some((s) => s.troop === squad.troop)) continue;
    // One squad is never most of the army, and worth grows slower than the number of heads.
    const wanted = Math.min(Math.max(need, 0), (worth * 2) / 5);
    const share = Math.min(1, (wanted / troopWorth(troop)) ** (4 / 3));
    const count = Math.max(1, Math.round(troop.count * share));
    // Neither a lone giant nor a handful of stragglers: such a squad stays at home this time.
    if (troopWorth(troop, count) > wanted * 1.5 || (share < 0.2 && chosen.length >= least)) continue;
    // Places and names are for the first round only: two squads cannot stand on one spot.
    chosen.push(i < squads.length ? { ...squad, count } : { troop: squad.troop, count });
    need -= troopWorth(troop, count);
  }
  return chosen;
}

/** Of the fallen, how many come back, and how strong the enemy of a scenario is; both in percent. */
export interface NextBattle {
  returnShare: number;
  foeShare: number;
  /** So many battles are still easier than usual, the next one included. */
  novice: number;
}

/** What a battle is like for somebody who has fought `fought` of their own before: the first ones forgive. */
export function nextBattle(
  rules: { returnShare: number; novice: { battles: number; returnShare: number; foeShare: readonly number[] } },
  fought: number,
  /** Of a hundred fallen, so many more come back: the infirmary. */
  rescued = 0,
): NextBattle {
  const share = (of: number): number => Math.min(100, of + rescued);
  const { battles, returnShare, foeShare } = rules.novice;
  const left = Math.max(0, battles - fought);
  return left > 0
    ? { returnShare: share(returnShare), foeShare: foeShare[fought] ?? foeShare.at(-1) ?? 100, novice: left }
    : { returnShare: share(rules.returnShare), foeShare: 100, novice: 0 };
}

/**
 * Who comes home: the living, and `returnShare` percent of the fallen. Those who go alone always do: wounded, carried
 * by friends, but alive, because half of one is nobody.
 */
export function comeHome(
  sent: Army,
  alive: Army,
  returnShare: number,
  troops: Record<string, Pick<Troop, "lone">> = {},
): { home: Army; lost: Army } {
  const home: Army = {};
  const lost: Army = {};
  for (const [troop, n] of Object.entries(sent)) {
    const living = Math.min(n, alive[troop] ?? 0);
    const healed = troops[troop]?.lone ? n - living : Math.floor(((n - living) * returnShare) / 100);
    if (living + healed > 0) home[troop] = living + healed;
    if (n - living - healed > 0) lost[troop] = n - living - healed;
  }
  return { home, lost };
}
