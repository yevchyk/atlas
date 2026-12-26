import {
  type Army,
  type BandView,
  CASTLE,
  GATE,
  type HolderView,
  type Holdings,
  type LeaderView,
  type Places,
  regroup,
  type SlotRules,
  type SlotSquad,
  settle,
  slotSize,
  slotsAt,
  takeFromArmy,
} from "@atlas/shared";
import { type Roster, slotRules } from "../data";
import type { Standings } from "./SlotBoard";

/** An army that stands on this device only: for try-outs without a server. */
export interface Camped {
  army: Army;
  holdings: Holdings;
}

interface With {
  known: Roster;
  leaders: readonly LeaderView[];
  bands: readonly BandView[];
  barracks: number;
  /** The rules of the content, unless a try-out has others. */
  rules?: SlotRules;
}

function settled({ army, holdings }: Camped, { known, leaders, bands, barracks, rules = slotRules }: With) {
  const { hero, castle } = slotsAt(rules, barracks);
  const most = { ...Object.fromEntries(leaders.map((l) => [l.id, hero])), [CASTLE]: castle };
  const at = { army, bands, most, size: slotSize(known.troops, rules), battles: new Set<string>() };
  return { most, ...settle(holdings, at) };
}

/** As the server would show them. */
export function standingsHere(camped: Camped, about: With): Standings {
  const { most, holdings, gate } = settled(camped, about);
  const holders = Object.entries(most).map(
    ([id, n]): HolderView => ({ id, most: n, here: holdings[id]?.here ?? [], away: [] }),
  );
  return { holders, gate, leaders: [...about.leaders], barracks: about.barracks };
}

export function placeHere(camped: Camped, places: Places, about: With): Camped {
  const next = { ...camped, holdings: regroup(settled(camped, about).holdings, places) };
  return { ...camped, holdings: settled(next, about).holdings };
}

/** A squad leaves for good. A band of a try-out always stays: nobody has earned it there. */
export function releaseHere(camped: Camped, { holder, ...squad }: SlotSquad & { holder: string }, about: With): Camped {
  const { holdings } = settled(camped, about);
  const own = about.bands.find((b) => b.id === squad.band)?.count ?? 0;
  const army = takeFromArmy(camped.army, { [squad.troop]: squad.count - own }) ?? camped.army;
  const here = [...(holdings[holder]?.here ?? [])];
  const at = here.findIndex((s) => s.troop === squad.troop && s.count === squad.count && s.band === squad.band);
  if (holder === GATE || at < 0) return { army, holdings };
  here.splice(at, 1, ...(own > 0 ? [{ ...squad, count: own }] : []));
  return { army, holdings: { ...holdings, [holder]: { ...holdings[holder], here } } };
}
