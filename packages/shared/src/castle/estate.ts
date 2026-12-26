import type { Army } from "../army/army";
import { beastLevel, lairLevel } from "../army/lair";
import type { Campaign } from "../content/campaign";
import type { TroopDwelling } from "../content/dwellings";
import type { EstateRules } from "../content/estate";
import type { Troop } from "../content/field";
import type { PlayerNation } from "../content/models";
import type { DwellingState, DwellingStock } from "./dwellings";

/**
 * The houses that give a player fighters. Whatever is found becomes a house: a full squad is given for the blueprint
 * of its home. So many houses stand as the town hall has places for; the rest lie in the archive and wait.
 */

/** Places for houses at a level of the town hall. */
export const placesAt = ({ places }: Pick<EstateRules, "places">, level: number): number =>
  places[Math.min(Math.max(level, 1), places.length) - 1] as number;

/** The next level that gives more places; null at the top. */
export function morePlaces(
  rules: Pick<EstateRules, "places">,
  level: number,
): { level: number; places: number } | null {
  const now = placesAt(rules, level);
  const at = rules.places.findIndex((n, i) => i + 1 > level && n > now);
  return at < 0 ? null : { level: at + 1, places: rules.places[at] as number };
}

/** The player knows how to build it: it belongs to their nation, or they have its blueprint. */
export const knowsHouse = (
  d: Pick<TroopDwelling, "id" | "nation" | "needsCard">,
  nation: PlayerNation,
  cards: readonly string[],
): boolean => cards.includes(d.id) || (d.nation === nation && !d.needsCard);

/** The first level at which a fighter comes to a house; null when they never do. */
const comesFrom = (d: TroopDwelling, troop: string): number | null => {
  const at = d.fighters.find((f) => f.troop === troop)?.perWeek.findIndex((n) => n > 0) ?? -1;
  return at < 0 ? null : at + 1;
};

/** Where fighters of a kind live: the house they come to soonest, and of two such the one that is more theirs. */
export function homeOf(troop: string, dwellings: readonly TroopDwelling[]): TroopDwelling | null {
  let best: { d: TroopDwelling; from: number; share: number } | null = null;
  for (const d of dwellings) {
    const from = comesFrom(d, troop);
    if (from === null) continue;
    const share = d.fighters.find((f) => f.troop === troop)?.share[from - 1] ?? 0;
    if (!best || from < best.from || (from === best.from && share > best.share)) best = { d, from, share };
  }
  return best?.d ?? null;
}

/** Fighters who can be given for a blueprint. */
export interface BlueprintOffer {
  troop: string;
  /** The house they would build. */
  dwelling: string;
  /** From this level on such fighters come to it. */
  from: number;
  have: number;
  need: number;
}

/**
 * What the nameless fighters of an army can be turned into, the nearest to a full squad first. Whose home the player
 * knows already are left out, and so is whoever goes alone: there is no second one like them.
 */
export function blueprintOffers(
  army: Army,
  dwellings: readonly TroopDwelling[],
  known: ReadonlySet<string>,
  troops: Readonly<Record<string, Troop>>,
  { squads }: Pick<EstateRules, "squads">,
): BlueprintOffer[] {
  return Object.entries(army)
    .flatMap(([id, have]): BlueprintOffer[] => {
      const troop = troops[id];
      const home = homeOf(id, dwellings);
      if (!troop || troop.lone || !home || have <= 0 || known.has(home.id)) return [];
      return [{ troop: id, dwelling: home.id, from: comesFrom(home, id) ?? 1, have, need: troop.count * squads }];
    })
    .sort((a, b) => b.have / b.need - a.have / a.need || a.troop.localeCompare(b.troop));
}

/** How often a won lair of a level leaves a golden card, percent: the beast of the day, or a lair with a boss. */
export function goldenChance(level: number, lair: Campaign["lair"], { golden }: Pick<EstateRules, "golden">): number {
  if (level <= 0) return 0;
  if (level >= beastLevel(lair)) return golden.beast;
  return lairLevel(lair, level).boss ? golden.boss : 0;
}

/** A house leaves the archive: the time it lay there does not count. */
export const wakeDwelling = (state: DwellingState, archivedAt: number, now: number): DwellingState => ({
  ...state,
  since: Object.fromEntries(
    Object.entries(state.since).map(([troop, at]) => [troop, at + Math.max(0, now - archivedAt)]),
  ),
});

/** In the archive nobody comes and nobody is let out. */
export const asleep = (stock: readonly DwellingStock[]): DwellingStock[] =>
  stock.map((s) => ({ ...s, ready: 0, next: null }));

/**
 * The master of a house waits at its door as soon as it has grown enough, unless the player has one like them. Before
 * that everybody sees who is going to come.
 */
export function masterAtDoor(d: TroopDwelling, level: number, have: boolean): DwellingStock | null {
  if (!d.master) return null;
  const { troop, from } = d.master;
  return { troop, perWeek: 0, ready: level >= from && !have ? 1 : 0, most: 1, next: null };
}

/** The places for houses as their owner sees them. */
export interface EstateView {
  places: number;
  /** How many of them are taken. */
  taken: number;
  /** The level of the town hall that gives more of them; null at the top. */
  next: { level: number; places: number } | null;
  /** What the fighters who are at home can be given for. */
  offers: BlueprintOffer[];
}
