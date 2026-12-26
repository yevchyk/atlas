import {
  type Army,
  addToArmy,
  blueprintOffers,
  type EstateView,
  estateView,
  gathering,
  hasMaster,
  housesView,
  isKnown,
  masterAtDoor,
  newDwelling,
  type Owner,
  type OwnHouse,
  placesAt,
  raiseDwelling,
  standingHouses,
  type TroopSources,
  takeFromArmy,
  takeFromDwelling,
  type WondersView,
  wakeDwelling,
  wonderGift,
  wonderRulesSchema,
} from "@atlas/shared";
import wondersJson from "../../../../content/world/wonders.json";
import { estateRules } from "../battle3d/data";

/** The rules of houses on this device, for a try-out: nothing costs anything and there is no server. */

export interface Settled extends Owner {
  built: Readonly<Record<string, OwnHouse>>;
  /** Level of the town hall. */
  hall: number;
  /** Places of power whose present is taken. */
  wonders: readonly string[];
}

const housesOf = (s: Settled) => new Map(Object.entries(s.built));
const put = <T extends Settled>(s: T, id: string, house: OwnHouse): T => ({ ...s, built: { ...s.built, [id]: house } });
const roomLeft = (s: Settled): boolean => standingHouses(housesOf(s)) < placesAt(estateRules, s.hall);

export function lookHere(s: Settled, from: TroopSources, now: number) {
  const houses = housesOf(s);
  const dwellings = housesView(from, s, houses, {}, now).map((d) => ({ ...d, cost: d.cost && {} }));
  const estate: EstateView = estateView(from, s, houses, s.hall, estateRules);
  return { dwellings, estate };
}

export function raiseHere<T extends Settled>(s: T, id: string, from: TroopSources, now: number): T {
  const d = from.dwellings.find((x) => x.id === id);
  if (!d || !isKnown(d, s, housesOf(s))) return s;
  const house = s.built[id];
  if (house) return put(s, id, { ...house, ...raiseDwelling(d, gathering(d, house, now), now) });
  return roomLeft(s) ? put(s, id, { ...newDwelling(d, now), archivedAt: null }) : s;
}

export function takeHere<T extends Settled>(s: T, id: string, from: TroopSources, now: number): T {
  const [d, house] = [from.dwellings.find((x) => x.id === id), s.built[id]];
  if (!d || !house || house.archivedAt !== null) return s;
  const { state, taken } = takeFromDwelling(d, gathering(d, house, now), now);
  const master = masterAtDoor(d, house.level, hasMaster(d, s.army));
  const all: Army = master?.ready ? { ...taken, [master.troop]: 1 } : taken;
  return { ...put(s, id, { ...house, ...state }), army: addToArmy(s.army, all) };
}

export function placeHouse<T extends Settled>(s: T, id: string, stands: boolean, now: number, instead?: string): T {
  if (stands && instead) return placeHouse(placeHouse(s, instead, false, now), id, true, now);
  const house = s.built[id];
  if (!house || (house.archivedAt === null) === stands || (stands && !roomLeft(s))) return s;
  return put(
    s,
    id,
    house.archivedAt === null
      ? { ...house, archivedAt: now }
      : { ...wakeDwelling(house, house.archivedAt, now), archivedAt: null },
  );
}

export function blueprintHere<T extends Settled>(s: T, troop: string, from: TroopSources): T {
  const known = new Set(from.dwellings.filter((d) => isKnown(d, s, housesOf(s))).map((d) => d.id));
  const offer = blueprintOffers(s.army, from.dwellings, known, from.troops, estateRules).find((o) => o.troop === troop);
  const army = offer && takeFromArmy(s.army, { [troop]: offer.need });
  return offer && army ? { ...s, army, cards: [...s.cards, offer.dwelling] } : s;
}

const rules = wonderRulesSchema.parse(wondersJson);

/** The places as somebody from Kharkiv would see them who stands under Palanok castle. */
export function wondersHere(s: Settled, from: TroopSources): WondersView {
  const built = new Set(Object.keys(s.built));
  return {
    home: "kharkiv",
    near: ["palanok"],
    wonders: rules.wonders.map((w) => {
      const taken = s.wonders.includes(w.id);
      return {
        id: w.id,
        name: w.name,
        region: rules.regions.find((r) => r.id === w.region)?.name ?? w.region,
        about: w.about,
        at: w.at ? { lat: w.at[0], lng: w.at[1] } : null,
        metres: w.metres ?? rules.metres,
        gives: taken ? null : wonderGift(w, built, from.dwellings),
        taken,
        task: w.region === "kharkiv" ? { won: 3, need: rules.lairs } : null,
      };
    }),
  };
}

export function visitHere<T extends Settled>(s: T, id: string, from: TroopSources, now: number): T {
  const gift = wondersHere(s, from).wonders.find((w) => w.id === id)?.gives;
  const d = from.dwellings.find((x) => x.id === gift);
  if (!d) return s;
  const house = { ...newDwelling(d, now), archivedAt: roomLeft(s) ? null : now };
  return { ...put(s, d.id, house), cards: [...s.cards, d.id], wonders: [...s.wonders, id] };
}
