import {
  type Balances,
  type Building,
  type BuildingStatus,
  buildingSchema,
  type CastleBuildingsView,
  type DwellingView,
  type EstateView,
  estateRulesSchema,
  fortLimits,
  fortRulesSchema,
  placesAt,
  type ResourceId,
  slotRulesSchema,
  type TroopDwelling,
  type TroopSources,
} from "@atlas/shared";
import estateJson from "../../../../content/battle/estate.json";
import fortJson from "../../../../content/battle/fort.json";
import slotsJson from "../../../../content/battle/slots.json";
import buildingsJson from "../../../../content/buildings.json";
import castleRules from "../../../../content/castle/rules.json";
import type { Roster } from "../battle3d/data";
import { plotOf } from "../town3d/plan";
import { lacking } from "../ui/Resource";
import { many } from "../ui/words";

/** What the household knows about its houses. The town, the panel under it and the ledger all read from here. */

const content = new Map(buildingsJson.map((b): [string, Building] => [b.id, buildingSchema.parse(b)]));

const fort = fortRulesSchema.parse(fortJson);
const slots = slotRulesSchema.parse(slotsJson);
const estate = estateRulesSchema.parse(estateJson);

export type Cost = Partial<Record<ResourceId, number>>;

/** Why the next work cannot begin now. */
export type Stop =
  | { why: "lack"; of: readonly ResourceId[] }
  | { why: "needs"; building: string; name: string; level: number }
  | { why: "busy"; until: number | null }
  | { why: "blueprint" }
  /** All places for houses of fighters are taken. */
  | { why: "place" };

/** What can be ordered for a house: its next level or a repair. */
export interface Work {
  what: "build" | "raise" | "repair";
  level: number;
  cost: Cost;
  /** How long it takes; null: it is done at once. */
  minutes: number | null;
  /** The neighbours lend a hand with the first houses of a castle. */
  helped: boolean;
  /** They raise the first house for fighters for nothing: the player only chooses which. */
  gift?: boolean;
  /** What it brings, in a few words. */
  gives: string | null;
  /** How it is without this work, when that is not seen anywhere. */
  beside?: string | null;
  stop: Stop | null;
}

export interface YardHouse {
  id: string;
  name: string;
  about: string;
  level: number;
  most: number;
  /** Fighters come to it: a house of the nation or a find. */
  fighters: boolean;
  /** It lies in the archive; `room`: there is a place for it in the castle now. */
  archived: boolean;
  room: boolean;
  /** Who lives there first of all: their face stands for a house without a painting. */
  face: string | null;
  /** Broken in a siege: it does not work. */
  hurt: boolean;
  works: { from: number; until: number; level: number } | null;
  /** What it gives as it stands. */
  now: string | null;
  /** Gold that has come in. */
  gold: number;
  /** There is enough gold to come for it. */
  calls: boolean;
  /** Those who wait at the door. */
  men: ReadonlyArray<{ troop: string; n: number }>;
  /** Heroes who can be hired right now. */
  heroes: number;
  work: Work | null;
}

const squads = ["загону", "загони", "загонів"] as const;

const n = (x: number) => x.toLocaleString("uk-UA");

/** What a house of the castle gives at one level. */
export function givesAt(id: string, level: number): string | null {
  const l = content.get(id)?.levels[level - 1];
  if (!l) return null;
  if (l.income.gold) {
    const day = `${n(l.income.gold)} золота на добу`;
    return id === estate.building
      ? `${day}, ${many(placesAt(estate, level), ["місце", "місця", "місць"])} для будівель бійців`
      : day;
  }
  if (l.storage.gold) return `тримає ${n(l.storage.gold)} золота`;
  if (l.exchangeRate) return `обмін за ${Math.round(l.exchangeRate * 100)}% ціни`;
  if (l.rescued) return `лікує ще ${l.rescued} зі 100 поранених`;
  if (l.recruits) return "новий герой: ще одна битва водночас";
  if (id === fort.building) {
    const { yard, ...most } = fortLimits(fort, level);
    const towers = most["archer-tower"] + most.cannon;
    return `двір ${(yard * fort.step) / 100} м завширшки, ${many(towers, ["вежа", "вежі", "веж"])}`;
  }
  const places = id === slots.building && slots.levels[level - 1];
  if (places) {
    const { hero, castle } = places;
    return hero === castle ? `по ${many(hero, squads)} герою й замку` : `${many(hero, squads)} герою, ${castle} замку`;
  }
  return null;
}

/** The first store is worth its price only beside what lies in the hall without it. */
const besideAt = (id: string, level: number): string | null =>
  level === 1 && content.get(id)?.levels[0]?.storage.gold
    ? `без нього ${n(castleRules.income.baseStorage.gold)}`
    : null;

/** Who comes to a house of the nation at one level. */
export function comesAt(house: TroopDwelling, level: number, nameOf: (troop: string) => string): string | null {
  const at = (l: number) => house.fighters.map((f) => ({ troop: f.troop, n: f.perWeek[l - 1] ?? 0 }));
  const sum = at(level).reduce((all, f) => all + f.n, 0);
  if (sum === 0) return null;
  const before = new Set(
    at(level - 1)
      .filter((f) => f.n > 0)
      .map((f) => f.troop),
  );
  const fresh = at(level).find((f) => level > 1 && f.n > 0 && !before.has(f.troop));
  const words = `${many(sum, ["боєць", "бійці", "бійців"])} на тиждень`;
  const also = [fresh?.troop, house.master?.from === level ? house.master.troop : undefined].filter((t) => t);
  return [words, ...also.map((t) => `ще й ${nameOf(t as string)}`)].join(", ");
}

/** Gold is worth a walk to the treasury after three hours of income, and always when nothing more fits in. */
export function goldCalls(income: CastleBuildingsView["income"]): boolean {
  const [gold, day, cap] = [income.ready.gold ?? 0, income.perDay.gold ?? 0, income.caps.gold ?? 0];
  return gold > 0 && (gold >= day / 8 || gold >= Math.floor(cap));
}

const shortOf = (purse: Balances | null, cost: Cost): Stop | null => {
  if (!purse) return { why: "lack", of: [] };
  const of = lacking(purse, cost);
  return of.length > 0 ? { why: "lack", of } : null;
};

interface NationYard {
  dwellings: readonly DwellingView[];
  estate: Pick<EstateView, "places" | "taken">;
  from: TroopSources;
  known: Roster;
  /** What the player has; null: not known yet, so nothing is promised. */
  purse: Balances | null;
}

/** The houses that send fighters. They stand without a castle too. */
export function nationHouses(p: NationYard): YardHouse[] {
  const room = p.estate.taken < p.estate.places;
  return p.dwellings.flatMap((d): YardHouse[] => {
    const about = p.from.dwellings.find((x) => x.id === d.id);
    if (!about) return [];
    const named = (troop: string) => p.known.troops[troop]?.name ?? troop;
    return [
      {
        id: d.id,
        name: about.name,
        about: about.about,
        level: d.level,
        most: about.cost.length,
        fighters: true,
        archived: d.archived,
        room,
        face: about.fighters[0]?.troop ?? null,
        hurt: false,
        works: null,
        now: d.level > 0 ? comesAt(about, d.level, named) : null,
        gold: 0,
        calls: false,
        men: d.level > 0 ? d.stock.filter((s) => s.ready > 0).map((s) => ({ troop: s.troop, n: s.ready })) : [],
        heroes: 0,
        work: d.archived
          ? null
          : d.cost && {
              what: d.level === 0 ? "build" : "raise",
              level: d.level + 1,
              cost: d.cost,
              minutes: null,
              helped: false,
              gift: d.level === 0 && Object.keys(d.cost).length === 0,
              gives: comesAt(about, d.level + 1, named),
              stop: !d.open
                ? { why: "blueprint" }
                : d.level === 0 && !room
                  ? { why: "place" }
                  : shortOf(p.purse, d.cost),
            },
      },
    ];
  });
}

export function yardOf(p: NationYard & { view: CastleBuildingsView }): YardHouse[] {
  const { view, purse } = p;
  const nameOf = (id: string) => view.buildings.find((b) => b.id === id)?.name ?? id;
  const until = view.buildings.flatMap((b) => (b.construction ? [Date.parse(b.construction.finishesAt)] : []));
  const busy = until.length > 0 ? Math.min(...until) : null;
  const short = (cost: Cost) => shortOf(purse, cost);

  const workOf = (b: BuildingStatus): Work | null => {
    if (b.damaged) {
      const cost = b.repairCost ?? {};
      return { what: "repair", level: b.level, cost, minutes: null, helped: false, gives: null, stop: short(cost) };
    }
    if (!b.next || b.construction) return null;
    const { level, cost, minutes } = b.next;
    const [needs] = Object.entries(b.missing);
    const usual = content.get(b.id)?.levels[level - 1]?.minutes ?? minutes;
    return {
      what: b.level === 0 ? "build" : "raise",
      level,
      cost,
      minutes,
      helped: minutes < usual,
      gives: givesAt(b.id, level),
      beside: besideAt(b.id, level),
      stop: needs
        ? { why: "needs", building: needs[0], name: nameOf(needs[0]), level: needs[1] }
        : b.problem === "busy"
          ? { why: "busy", until: busy }
          : short(cost),
    };
  };

  const castle = view.buildings.map((b): YardHouse => {
    const c = b.construction;
    return {
      id: b.id,
      name: b.name,
      about: b.description,
      level: b.level,
      most: b.maxLevel,
      fighters: false,
      archived: false,
      room: false,
      face: null,
      hurt: b.damaged ?? false,
      works: c ? { from: Date.parse(c.startedAt), until: Date.parse(c.finishesAt), level: c.level } : null,
      now: b.level > 0 ? givesAt(b.id, b.level) : null,
      gold: b.id === "town-hall" ? (view.income.ready.gold ?? 0) : 0,
      calls: b.id === "town-hall" && goldCalls(view.income),
      men: [],
      heroes: plotOf[b.id] === "guest" && b.level > 0 ? view.recruits.reduce((sum, r) => sum + r.available, 0) : 0,
      work: workOf(b),
    };
  });

  return [...castle, ...nationHouses(p)];
}

/** Fighters at the door of a house. */
export const menAt = (h: YardHouse): number => h.men.reduce((sum, m) => sum + m.n, 0);
/** Something lies there and only waits to be taken. */
export const yields = (h: YardHouse): boolean => h.calls || h.men.length > 0;
/** It can be ordered this very moment. */
export const affordable = (h: YardHouse): boolean => h.work !== null && h.work.stop === null;

/** The order of the ledger: to take, to repair, to build, being built, out of reach, finished, in the archive. */
export function urgency(h: YardHouse): number {
  if (yields(h)) return 0;
  if (h.hurt) return 1;
  if (affordable(h)) return 2;
  if (h.works) return 3;
  if (h.archived) return 6;
  return h.work ? 4 : 5;
}

/** The most urgent houses first, the rest as they stand. */
export const byUrgency = (houses: readonly YardHouse[]): YardHouse[] =>
  houses
    .map((h, i) => ({ h, i }))
    .sort((a, b) => urgency(a.h) - urgency(b.h) || a.i - b.i)
    .map(({ h }) => h);

/** Who has a place in the castle; the others lie in the archive. */
export const stands = (h: YardHouse): boolean => h.level > 0 && !h.archived;

/** Fighters have a house to come to, or will have one soon. */
export const guarded = (houses: readonly YardHouse[]): boolean => houses.some((h) => h.fighters && stands(h));

/**
 * What to build first: a broken house, then one house for fighters while there is none, then whatever costs least.
 * The first ones are named over the town, the rest only wear a hammer.
 */
export function advised(houses: readonly YardHouse[], values: Cost): string[] {
  const price = (h: YardHouse) =>
    Object.entries(h.work?.cost ?? {}).reduce((sum, [id, x]) => sum + (x ?? 0) * (values[id as ResourceId] ?? 1), 0);
  const cheap = houses.filter(affordable).sort((a, b) => price(a) - price(b));
  const barracks = guarded(houses) ? undefined : cheap.find((h) => h.fighters);
  const first = (h: YardHouse) => (h.hurt ? 2 : h === barracks ? 1 : 0);
  return cheap.sort((a, b) => first(b) - first(a)).map((h) => h.id);
}
