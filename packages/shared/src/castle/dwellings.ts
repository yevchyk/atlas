import type { TroopDwelling } from "../content/dwellings";

const day = 24 * 60 * 60 * 1000;
const week = 7 * day;
/**
 * The first ones come with the last nail: whoever has just got a place to come to waits at the door as if for a day,
 * and of those who are few there is one.
 */
const welcome = (perWeek: number): number => Math.max(day, Math.ceil(week / perWeek));

/** What a building of fighters remembers: its level and, for every fighter, since when they have been gathering. */
export interface DwellingState {
  level: number;
  /** Milliseconds, by troop id. */
  since: Record<string, number>;
}

export interface DwellingStock {
  troop: string;
  perWeek: number;
  /** Fighters ready to be taken now. */
  ready: number;
  most: number;
  /** Milliseconds until the next one comes; null when the building is full or gives none. */
  next: number | null;
}

function rateOf(dwelling: TroopDwelling, troop: string, level: number): number {
  return dwelling.fighters.find((f) => f.troop === troop)?.perWeek[level - 1] ?? 0;
}

/** Fighters come by themselves: their number follows from the time that has passed, nothing ticks. */
export function dwellingStock(dwelling: TroopDwelling, state: DwellingState, now: number): DwellingStock[] {
  return dwelling.fighters.map(({ troop }) => {
    const perWeek = rateOf(dwelling, troop, state.level);
    const most = Math.ceil((perWeek * dwelling.holdsDays) / 7);
    const passed = Math.max(0, now - (state.since[troop] ?? now));
    const ready = Math.min(most, Math.floor((passed * perWeek) / week));
    const next = perWeek === 0 || ready >= most ? null : Math.ceil(((ready + 1) * week) / perWeek - passed);
    return { troop, perWeek, ready, most, next };
  });
}

/**
 * What the next level costs; null when there is none. The very first house for fighters is raised by the neighbours
 * for nothing, whatever the gold has gone to before: `first` is true for a house of the player's own nation while
 * nothing stands. One that needs a card is nobody's gift.
 */
export function dwellingCost(
  dwelling: TroopDwelling,
  level: number,
  first: boolean,
): TroopDwelling["cost"][number] | null {
  const cost = dwelling.cost[level];
  if (!cost) return null;
  return first && level === 0 && !dwelling.needsCard ? {} : { ...cost };
}

/** A house that has just been built. */
export function newDwelling(dwelling: TroopDwelling, now: number): DwellingState {
  const from = (rate: number) => (rate > 0 ? now - welcome(rate) : now);
  return {
    level: 1,
    since: Object.fromEntries(dwelling.fighters.map(({ troop }) => [troop, from(rateOf(dwelling, troop, 1))])),
  };
}

/**
 * Takes everybody who is ready, or as many as `room` lets in: the others go on waiting. The one who is still on the
 * way does not start over.
 */
export function takeFromDwelling(
  dwelling: TroopDwelling,
  state: DwellingState,
  now: number,
  room: (troop: string, ready: number) => number = (_, ready) => ready,
): { state: DwellingState; taken: Record<string, number> } {
  const since = { ...state.since };
  const taken: Record<string, number> = {};
  for (const stock of dwellingStock(dwelling, state, now)) {
    const count = Math.min(stock.ready, Math.max(0, stock.ready === 0 ? 0 : room(stock.troop, stock.ready)));
    if (count === 0) continue;
    taken[stock.troop] = count;
    const spent = (n: number) => Math.ceil((n * week) / stock.perWeek);
    since[stock.troop] =
      stock.next === null ? now - spent(stock.ready - count) : (state.since[stock.troop] ?? now) + spent(count);
  }
  return { state: { ...state, since }, taken };
}

/** A new level counts from now on: what has gathered at the old speed is kept as time at the new one. Newcomers come at once. */
export function raiseDwelling(dwelling: TroopDwelling, state: DwellingState, now: number): DwellingState {
  const level = Math.min(state.level + 1, dwelling.fighters[0]?.perWeek.length ?? 1);
  if (level === state.level) return state;
  const since: Record<string, number> = {};
  for (const { troop } of dwelling.fighters) {
    const old = rateOf(dwelling, troop, state.level);
    const fresh = rateOf(dwelling, troop, level);
    const passed = Math.min(Math.max(0, now - (state.since[troop] ?? now)), dwelling.holdsDays * day);
    since[troop] = fresh === 0 ? now : old === 0 ? now - welcome(fresh) : now - Math.floor((passed * old) / fresh);
  }
  return { level, since };
}
