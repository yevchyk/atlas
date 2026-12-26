import {
  distanceMeters,
  type Guard,
  type GuardRules,
  guarded,
  guardRulesSchema,
  type LatLng,
  type PlayerNation,
  playerNationSchema,
  seededGuard,
  toldAt,
} from "@atlas/shared";
import json from "../../../../content/world/guards.json";
import type { Landmark } from "./landmarks";

/** «Варта»: who stands at the sights of the city, as far as this phone knows. */
export const guardRules: GuardRules = guardRulesSchema.parse(json);
export const MOST_STRENGTH = guardRules.worth.length;

/** What the server has told: only the sights where the guard is not as it would be by itself. */
export type GuardNews = ReadonlyMap<string, Guard | null>;

/** What the player has seen at a sight with their own eyes. It stays on the phone. */
interface Met {
  guard: Guard | null;
  at: number;
}
const [metKey, putKey, toldKey] = ["atlas.guards", "atlas.guards.put", "atlas.guards.told"];

function read<T>(key: string): Record<string, T> {
  try {
    const known: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return known && typeof known === "object" ? (known as Record<string, T>) : {};
  } catch {
    return {};
  }
}
function write(key: string, known: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(known));
  } catch {
    // A private window: the city tells of it a little later.
  }
}

export const getMet = () => read<Met>(metKey);

/** Remembers who stands at a sight until the news of the city say the same. `put`: the player has put them there. */
export function meetGuard(id: string, guard: Guard | null, put = false, now = Date.now()): void {
  const fresh = Object.entries(getMet()).filter(([, met]) => now < toldAt(met.at, guardRules));
  write(metKey, { ...Object.fromEntries(fresh), [id]: { guard, at: now } });
  if (put) write(putKey, { ...read(putKey), [id]: now });
}

/** Pennants are explained to whoever sees them for the first time. */
export const guardsAreNew = (): boolean => read<boolean>(toldKey).told !== true;
export const guardsAreKnown = (): void => write(toldKey, { told: true });

/** Whether a battle has put the player's side at a sight. */
export const taken = ({ before, after }: { before: Guard | null; after: Guard | null }): boolean =>
  after !== null && (before?.nation !== after.nation || after.strength > before.strength);

export interface Lost {
  place: Landmark;
  guard: Guard | null;
}

/**
 * Sights where the player has put a guard and where somebody else stands now. Each is told once: the server does not
 * know whose guard it was, only this phone does.
 */
export function lostOf(
  sights: readonly Landmark[],
  guards: ReadonlyMap<string, Guard | null>,
  own: PlayerNation,
): Lost[] {
  const put = read<number>(putKey);
  const lost = sights.flatMap((place) => {
    const guard = guards.get(place.id);
    return put[place.id] !== undefined && guard !== undefined && guard?.nation !== own ? [{ place, guard }] : [];
  });
  if (lost.length > 0) {
    const gone = new Set(lost.map((l) => l.place.id));
    write(putKey, Object.fromEntries(Object.entries(put).filter(([id]) => !gone.has(id))));
  }
  return lost;
}

/** Who stands at each of the sights that have a guard: the eyes of the player come first, then the news, then the week. */
export function guardsOf(
  sights: readonly Landmark[],
  news: GuardNews,
  met: Record<string, Met>,
  now: number,
): Map<string, Guard | null> {
  return new Map(
    sights.flatMap((sight) => {
      if (!guarded(sight, guardRules)) return [];
      const seen = met[sight.id];
      if (seen && now < toldAt(seen.at, guardRules)) return [[sight.id, seen.guard] as const];
      const told = news.get(sight.id);
      return [[sight.id, told === undefined ? seededGuard(sight.id, now, guardRules) : told] as const];
    }),
  );
}

/** So many sights around are held by one side, or by nobody. */
export interface Held {
  nation: PlayerNation | null;
  count: number;
  nearest: Landmark;
}

/** Whose the city is: the side with the most sights first, those that nobody guards last. */
export function tallyOf(
  sights: readonly Landmark[],
  guards: ReadonlyMap<string, Guard | null>,
  here: LatLng | null,
): Held[] {
  const away = (place: Landmark) => (here ? distanceMeters(here, place.at) : 0);
  const all = sights.filter((place) => guards.has(place.id)).sort((a, b) => away(a) - away(b));
  return [...playerNationSchema.options, null]
    .flatMap((nation) => {
      const own = all.filter((place) => (guards.get(place.id)?.nation ?? null) === nation);
      return own[0] ? [{ nation, count: own.length, nearest: own[0] }] : [];
    })
    .sort((a, b) => Number(a.nation === null) - Number(b.nation === null) || b.count - a.count);
}

export type GuardAct = "change" | "stand" | "raise";

/** What the plate of a sight says about its guard, and what can be done there. `left`: times to stand today. */
export function guardWords(
  guard: Guard | null,
  own: PlayerNation,
  near: boolean,
  left: number,
): { say: string; about: string; act: GuardAct | null } {
  const say = guard ? (guardRules.names[guard.nation] ?? "Варта") : "Варти немає";
  const strength = guard ? `сила ${guard.strength} з ${MOST_STRENGTH}` : "";
  if (guard && guard.nation !== own) {
    const about = `${strength[0]?.toUpperCase()}${strength.slice(1)}`;
    return near ? { say, about, act: "change" } : { say, about: `${about}. Дійди, і зміниш її на свою`, act: null };
  }
  if (guard && guard.strength >= MOST_STRENGTH) return { say, about: "Твоя сторона. Міцнішої не буває", act: null };
  const mine = guard ? `Твоя сторона, ${strength}` : "";
  if (!near) return { say, about: mine || "Дійди й постав свою", act: null };
  if (left === 0)
    return { say, about: [mine, "На сьогодні досить, приходь завтра"].filter(Boolean).join(". "), act: null };
  return { say, about: mine || "Постав свою, і місце за твоєю стороною", act: guard ? "raise" : "stand" };
}

/** How a guard is written into the name of a map icon: "zona2", with "!" for one's own. */
export const guardCode = (guard: Guard | null | undefined, own: PlayerNation | null): string =>
  guard ? `${guard.nation}${guard.strength}${guard.nation === own ? "!" : ""}` : "";

export function readCode(code: string): { guard: Guard; own: boolean } | null {
  const [, nation, strength, mark] = /^([a-z]+)(\d)(!?)$/.exec(code) ?? [];
  const known = playerNationSchema.safeParse(nation);
  return known.success ? { guard: { nation: known.data, strength: Number(strength) }, own: mark === "!" } : null;
}
