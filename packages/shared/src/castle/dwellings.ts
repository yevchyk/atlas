import type { TroopDwelling } from "../content/dwellings";

const day = 24 * 60 * 60 * 1000;
/** The first ones come with the last nail: whoever has just got a place to come to waits at the door as if for a day. */
const welcome = day;

/** What a building of fighters remembers: its level and, for every fighter, since when they have been gathering. */
export interface DwellingState {
  level: number;
  /** Milliseconds, by troop id. */
  since: Record<string, number>;
}

export interface DwellingStock {
  troop: string;
  perDay: number;
  /** Fighters ready to be taken now. */
  ready: number;
  most: number;
  /** Milliseconds until the next one comes; null when the building is full or gives none. */
  next: number | null;
}

function rateOf(dwelling: TroopDwelling, troop: string, level: number): number {
  return dwelling.fighters.find((f) => f.troop === troop)?.perDay[level - 1] ?? 0;
}

/** Fighters come by themselves: their number follows from the time that has passed, nothing ticks. */
export function dwellingStock(dwelling: TroopDwelling, state: DwellingState, now: number): DwellingStock[] {
  return dwelling.fighters.map(({ troop }) => {
    const perDay = rateOf(dwelling, troop, state.level);
    const most = perDay * dwelling.holdsDays;
    const passed = Math.max(0, now - (state.since[troop] ?? now));
    const ready = Math.min(most, Math.floor((passed * perDay) / day));
    const next = perDay === 0 || ready >= most ? null : Math.ceil(((ready + 1) * day) / perDay - passed);
    return { troop, perDay, ready, most, next };
  });
}

/**
 * What the next level costs; null when there is none. The very first house for fighters is raised by the neighbours
 * for nothing, whatever the gold has gone to before; one that needs a card is nobody's gift.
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
  const comes = (troop: string) => rateOf(dwelling, troop, 1) > 0;
  return {
    level: 1,
    since: Object.fromEntries(dwelling.fighters.map(({ troop }) => [troop, comes(troop) ? now - welcome : now])),
  };
}

/** Takes everybody who is ready. The one who is still on the way does not start over. */
export function takeFromDwelling(
  dwelling: TroopDwelling,
  state: DwellingState,
  now: number,
): { state: DwellingState; taken: Record<string, number> } {
  const since = { ...state.since };
  const taken: Record<string, number> = {};
  for (const stock of dwellingStock(dwelling, state, now)) {
    if (stock.ready === 0) continue;
    taken[stock.troop] = stock.ready;
    since[stock.troop] =
      stock.next === null ? now : (state.since[stock.troop] ?? now) + Math.ceil((stock.ready * day) / stock.perDay);
  }
  return { state: { ...state, since }, taken };
}

/** A new level counts from now on: what has gathered at the old speed is kept as time at the new one. Newcomers come at once. */
export function raiseDwelling(dwelling: TroopDwelling, state: DwellingState, now: number): DwellingState {
  const level = Math.min(state.level + 1, dwelling.fighters[0]?.perDay.length ?? 1);
  if (level === state.level) return state;
  const since: Record<string, number> = {};
  for (const { troop } of dwelling.fighters) {
    const old = rateOf(dwelling, troop, state.level);
    const fresh = rateOf(dwelling, troop, level);
    const passed = Math.min(Math.max(0, now - (state.since[troop] ?? now)), dwelling.holdsDays * day);
    since[troop] = fresh === 0 ? now : old === 0 ? now - welcome : now - Math.floor((passed * old) / fresh);
  }
  return { level, since };
}
