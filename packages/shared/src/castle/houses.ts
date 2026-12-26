import type { DwellingView } from "../api/army";
import type { Army } from "../army/army";
import type { TroopSources } from "../content/campaign";
import type { TroopDwelling } from "../content/dwellings";
import type { EstateRules } from "../content/estate";
import type { PlayerNation } from "../content/models";
import { type DwellingState, dwellingCost, dwellingStock } from "./dwellings";
import { asleep, blueprintOffers, type EstateView, knowsHouse, masterAtDoor, morePlaces, placesAt } from "./estate";

/** The houses of fighters of one player: what they know, what stands, what lies in the archive. */

export interface OwnHouse extends DwellingState {
  /** Since when it lies in the archive, milliseconds; null when it stands. */
  archivedAt: number | null;
}
export type OwnHouses = ReadonlyMap<string, OwnHouse>;

/** Whose houses these are. */
export interface Owner {
  nation: PlayerNation;
  cards: readonly string[];
  army: Army;
}

/** Fighters the forge has added to a building after it was built start gathering when they are first seen. */
export const gathering = (d: TroopDwelling, state: DwellingState, now: number): DwellingState => ({
  level: state.level,
  since: Object.fromEntries(d.fighters.map((f) => [f.troop, state.since[f.troop] ?? now])),
});

export const standingHouses = (houses: OwnHouses): number =>
  [...houses.values()].filter((h) => h.archivedAt === null).length;

/** The neighbours raise the first house of the player's own nation, whatever has been found or given before it. */
export const firstOfNation = (dwellings: readonly TroopDwelling[], owner: Owner, houses: OwnHouses): boolean =>
  !dwellings.some((d) => d.nation === owner.nation && houses.has(d.id));

export const isKnown = (d: TroopDwelling, owner: Owner, houses: OwnHouses): boolean =>
  houses.has(d.id) || knowsHouse(d, owner.nation, owner.cards);

/** Somebody who goes alone is with the player already, at home or in a battle. */
export const hasMaster = (d: TroopDwelling, ...armies: Army[]): boolean =>
  armies.some((a) => (a[d.master?.troop ?? ""] ?? 0) > 0);

/** The houses of the player's nation and all others they know of. */
export function housesView(
  { dwellings }: Pick<TroopSources, "dwellings">,
  owner: Owner,
  houses: OwnHouses,
  away: Army,
  now: number,
): DwellingView[] {
  const first = firstOfNation(dwellings, owner, houses);
  return dwellings
    .filter((d) => d.nation === owner.nation || isKnown(d, owner, houses))
    .map((d) => {
      const house = houses.get(d.id);
      const level = house?.level ?? 0;
      const archived = house !== undefined && house.archivedAt !== null;
      const master = masterAtDoor(d, level, hasMaster(d, owner.army, away));
      const stock = [
        ...dwellingStock(d, house ? gathering(d, house, now) : { level: 1, since: {} }, now),
        ...(master ? [master] : []),
      ];
      return {
        id: d.id,
        level,
        open: isKnown(d, owner, houses),
        archived,
        cost: dwellingCost(d, level, first && d.nation === owner.nation),
        stock: archived ? asleep(stock) : stock,
      };
    });
}

/** The places for them, by the level of the town hall, and what the army at home can be given for. */
export function estateView(
  { dwellings, troops }: Pick<TroopSources, "dwellings" | "troops">,
  owner: Owner | null,
  houses: OwnHouses,
  hall: number,
  rules: EstateRules,
): EstateView {
  const known = new Set(owner ? dwellings.filter((d) => isKnown(d, owner, houses)).map((d) => d.id) : []);
  return {
    places: placesAt(rules, hall),
    taken: standingHouses(houses),
    next: morePlaces(rules, hall),
    offers: owner ? blueprintOffers(owner.army, dwellings, known, troops, rules) : [],
  };
}
