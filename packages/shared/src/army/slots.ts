import type { Troop } from "../content/field";
import type { SlotRules } from "../content/slots";
import type { Army } from "./army";

/**
 * Places for squads, as in Heroes V: every hero and the castle have so many, and one kind of fighter stands in each.
 * Whoever finds no place waits at the gate: they neither fight nor guard, but nobody sends them away except the
 * player.
 */

/** A squad in its place. `count` takes in the recruits who fill up a squad with a name. */
export interface SlotSquad {
  troop: string;
  count: number;
  /** Id of a squad with a name. */
  band?: string;
}

/** The castle among those who hold places; the others are leaders, by their ids. */
export const CASTLE = "castle";
/** Those without a place, where a squad is named by whom it stands with. */
export const GATE = "gate";

/** The places of one holder: those who stand there, and those who are at a battle and will come back to them. */
export interface Holding {
  here: SlotSquad[];
  away?: { battle: string; squads: SlotSquad[] };
}
export type Holdings = Record<string, Holding>;

/** Who has to stand somewhere, and where there is room. */
export interface Muster {
  /** Nameless fighters at home. */
  army: Army;
  /** Squads with a name at home; `count` without recruits. */
  bands: ReadonlyArray<{ id: string; troop: string; count: number }>;
  /** How many places each has: leaders first, the most important one before others, the castle last. */
  most: Readonly<Record<string, number>>;
  /** The most of a kind in one place. */
  size: (troop: string) => number;
  /** Battles that go on. Whoever was at another one is back. */
  battles: ReadonlySet<string>;
}

export interface Settled {
  holdings: Holdings;
  gate: SlotSquad[];
}

/** How many of a kind one place takes. */
export const slotSize =
  (troops: Record<string, Troop>, rules: Pick<SlotRules, "oneSquad">) =>
  (troop: string): number =>
    rules.oneSquad ? (troops[troop]?.count ?? 1) : Number.POSITIVE_INFINITY;

export function slotsAt({ levels }: Pick<SlotRules, "levels">, level: number): SlotRules["levels"][number] {
  return levels[Math.min(Math.max(level, 1), levels.length) - 1] as SlotRules["levels"][number];
}

/** A hero at a battle gets nobody new until they come back; the castle always can. */
export const isLocked = (id: string, holding: Holding | undefined): boolean => id !== CASTLE && !!holding?.away;

/** Places nobody stands in and nobody is coming back to. */
export const freePlaces = (h: Holding, most: number): number =>
  Math.max(0, most - h.here.length - (h.away?.squads.length ?? 0));

/**
 * Finds a place for somebody new. Whoever has just come back stays with `first`, their hero. Others fill up those of
 * their kind before they take a place of their own: with heroes first, for those lead battles. Free places are given
 * in the castle first. Changes the holdings; returns how many are left without a place.
 */
function seat(
  holdings: Holdings,
  squad: SlotSquad,
  m: Pick<Muster, "most" | "size">,
  first: readonly string[],
): number {
  const others = Object.keys(m.most).filter((id) => !first.includes(id) && !isLocked(id, holdings[id]));
  const size = m.size(squad.troop);
  let left = squad.count;
  const join = (ids: readonly string[]) => {
    if (squad.band !== undefined) return;
    for (const s of ids.flatMap((id) => holdings[id]?.here ?? [])) {
      if (s.troop !== squad.troop) continue;
      const more = Math.min(left, Math.max(0, size - s.count));
      s.count += more;
      left -= more;
    }
  };
  const stand = (ids: readonly string[]) => {
    for (const id of ids) {
      const h = holdings[id];
      if (!h || left === 0 || freePlaces(h, m.most[id] ?? 0) === 0) continue;
      h.here.push({ ...squad, count: left });
      left = 0;
    }
  };
  join(first);
  stand(first);
  join(others);
  stand([...others.filter((id) => id === CASTLE), ...others.filter((id) => id !== CASTLE)]);
  return left;
}

/**
 * Everybody in their places. Starts from how they stood, whatever has happened since: the fallen leave their places,
 * those who are back from a battle return to the hero who led them, newcomers take what is free. The same twice over
 * changes nothing.
 */
export function settle(kept: Holdings, m: Muster): Settled {
  const left: Army = { ...m.army };
  const bands = new Map(m.bands.filter((b) => b.count > 0).map((b) => [b.id, b]));
  const holdings: Holdings = {};
  /** Heroes who are new, and all who have just come back: their people go to them before anybody else. */
  const first: string[] = [];
  for (const [id, most] of Object.entries(m.most)) {
    const old = kept[id];
    const away = old?.away && m.battles.has(old.away.battle) ? old.away : undefined;
    if (old ? old.away && !away : id !== CASTLE) first.push(id);
    const here: SlotSquad[] = [];
    for (const s of old?.here ?? []) {
      if (here.length >= most) break;
      const band = s.band === undefined ? undefined : bands.get(s.band);
      const size = m.size(s.troop);
      const own = band?.count ?? 0;
      const recruits = Math.min(Math.max(0, s.count - own), Math.max(0, size - own), left[s.troop] ?? 0);
      if (own + recruits === 0) continue;
      left[s.troop] = (left[s.troop] ?? 0) - recruits;
      if (band) bands.delete(band.id);
      here.push({ troop: s.troop, count: own + recruits, ...(band ? { band: band.id } : {}) });
    }
    holdings[id] = { here, ...(away ? { away } : {}) };
  }
  const named = [...bands.values()].map((b) => ({ troop: b.troop, count: b.count, band: b.id }));
  const nameless = Object.entries(left).flatMap(([troop, n]) => {
    const squads: SlotSquad[] = [];
    for (let rest = n; rest > 0; rest -= m.size(troop)) squads.push({ troop, count: Math.min(rest, m.size(troop)) });
    return squads;
  });
  // Full squads before handfuls: it is a handful that may have to wait.
  const share = (s: SlotSquad) => s.count / m.size(s.troop);
  nameless.sort((a, b) => share(b) - share(a) || a.troop.localeCompare(b.troop));
  const gate = [...named, ...nameless].flatMap((squad) => {
    const rest = seat(holdings, squad, m, first);
    return rest > 0 ? [{ ...squad, count: rest }] : [];
  });
  return { holdings, gate };
}

/** How many more of a kind would find a place. */
export function roomFor(holdings: Holdings, troop: string, m: Pick<Muster, "most" | "size">): number {
  const size = m.size(troop);
  let room = 0;
  for (const [id, most] of Object.entries(m.most)) {
    const h = holdings[id];
    if (!h || isLocked(id, h)) continue;
    const free = freePlaces(h, most);
    if (free > 0) room += free * size;
    for (const s of h.here) if (s.troop === troop) room += Math.max(0, size - s.count);
  }
  return room;
}

/**
 * Squads leave for a battle: those of their hero first, then those of the `lenders`, as if they had been handed over
 * just before. The castle lends unless told otherwise. Without a hero everybody at home may go; the castle itself
 * sends only its own. Null when some of them are not there.
 */
export function sendOff(
  holdings: Holdings,
  { leader, battle, lenders = [CASTLE] }: { leader: string | null; battle: string; lenders?: readonly string[] },
  squads: readonly SlotSquad[],
): Holdings | null {
  const next: Holdings = Object.fromEntries(
    Object.entries(holdings).map(([id, h]) => [id, { ...h, here: h.here.map((s) => ({ ...s })) }]),
  );
  const from = [...new Set(leader === null ? Object.keys(next) : [leader, ...lenders])].filter(
    (id) => !isLocked(id, next[id]),
  );
  const standing = () => from.flatMap((id) => next[id]?.here ?? []);
  for (const wanted of squads) {
    let need = wanted.count;
    const take = (s: SlotSquad) => {
      const n = Math.min(need, s.count);
      need -= n;
      s.count -= n;
      // Whoever of them stays behind has lost the name with those who went.
      if (wanted.band !== undefined) delete s.band;
    };
    if (wanted.band !== undefined) {
      const named = standing().find((s) => s.band === wanted.band && s.troop === wanted.troop);
      if (!named) return null;
      take(named);
    }
    const alike = standing().filter((s) => s.troop === wanted.troop && s.band === undefined && s.count > 0);
    // A squad just as large is the one that was meant; then as few places as possible are touched.
    alike.sort((a, b) => Number(b.count === need) - Number(a.count === need));
    for (const s of alike) if (need > 0) take(s);
    // Recruits of a squad with a name may go without it; the squad itself may not.
    if (need > 0) return null;
    for (const id of from) {
      const h = next[id];
      if (h) h.here = h.here.filter((s) => s.count > 0);
    }
  }
  const h = leader === null ? undefined : next[leader];
  if (h) h.away = { battle, squads: squads.map((s) => ({ ...s })) };
  return next;
}

/** Squads as they go to a field: no larger than a full one, whatever a place may hold. */
export function squadsOnField(slots: readonly SlotSquad[], troops: Record<string, Pick<Troop, "count">>): SlotSquad[] {
  return slots.flatMap((s) => {
    const full = Math.max(1, troops[s.troop]?.count ?? s.count);
    const squads: SlotSquad[] = [{ ...s, count: Math.min(s.count, full) }];
    for (let left = s.count - full; left > 0; left -= full) {
      squads.push({ troop: s.troop, count: Math.min(left, full) });
    }
    return squads;
  });
}

// ---------------------------------------------------------------------------------------------------
// What the player does with their own hands

/** Where a squad stands: with whom, and which one from the first. `at` past the last one is a free place. */
export interface SlotSpot {
  holder: string;
  at: number;
}

/** How everybody stands as the player sees it and moves them about. The gate is a holder like others here. */
export type Places = Record<string, SlotSquad[]>;

/** What the hands have to know about the places of a holder and about a kind of fighters. */
export interface PlaceRules {
  free: (holder: string) => number;
  /** Their hero is at a battle: squads may leave, and nobody comes. */
  locked: (holder: string) => boolean;
  size: (troop: string) => number;
}

/** What a touch on a second place would do with a squad that is held; null: nothing. */
export function moveSquad(places: Places, from: SlotSpot, to: SlotSpot, rules: PlaceRules): Places | null {
  const { free, locked, size } = rules;
  const held = places[from.holder]?.[from.at];
  if (!held || !places[to.holder] || locked(to.holder)) return null;
  if (from.holder === to.holder && from.at === to.at) return null;
  const next: Places = Object.fromEntries(
    Object.entries(places).map(([id, squads]) => [id, squads.map((s) => ({ ...s }))]),
  );
  const [out, into] = [next[from.holder] as SlotSquad[], next[to.holder] as SlotSquad[]];
  const other = into[to.at];
  if (!other) {
    if (from.holder === to.holder || to.holder === GATE || free(to.holder) <= 0) return null;
    out.splice(from.at, 1);
    into.push({ ...held });
    return next;
  }
  // Two squads with names stay two squads.
  const room = size(other.troop) - other.count;
  if (other.troop === held.troop && !(other.band && held.band) && room > 0) {
    const both = other.count + held.count;
    const count = Math.min(both, size(held.troop));
    const band = other.band ?? held.band;
    into[to.at] = { troop: held.troop, count, ...(band ? { band } : {}) };
    if (both > count) out[from.at] = { troop: held.troop, count: both - count };
    else out.splice(from.at, 1);
    return next;
  }
  if (locked(from.holder)) return null;
  // Whoever comes from the gate would only fill up the place of those they have sent there.
  if (from.holder === GATE && other.troop === held.troop && !other.band && !held.band) return null;
  out[from.at] = { ...other };
  into[to.at] = { ...held };
  return next;
}

/** Holdings as the player wants them. A hero at a battle gives somebody away, but gets nobody. */
export function regroup(holdings: Holdings, places: Places): Holdings {
  return Object.fromEntries(
    Object.entries(holdings).map(([id, h]): [string, Holding] => {
      const wanted = places[id];
      if (!wanted) return [id, h];
      if (!isLocked(id, h)) return [id, { ...h, here: wanted }];
      const were = [...h.here];
      const here = wanted.filter((s) => {
        const at = were.findIndex((w) => w.troop === s.troop && w.band === s.band && w.count >= s.count);
        if (at >= 0) were.splice(at, 1);
        return at >= 0;
      });
      return [id, { ...h, here }];
    }),
  );
}

/** A half goes to a free place beside; null when there is none or nobody to divide. */
export function splitSquad(
  places: Places,
  { holder, at }: SlotSpot,
  { free, locked }: Pick<PlaceRules, "free" | "locked">,
): Places | null {
  const squad = places[holder]?.[at];
  if (!squad || squad.band !== undefined || squad.count < 2 || holder === GATE) return null;
  if (locked(holder) || free(holder) <= 0) return null;
  const half = Math.floor(squad.count / 2);
  const list = (places[holder] as SlotSquad[]).map((s, i) => (i === at ? { ...s, count: s.count - half } : s));
  return { ...places, [holder]: [...list, { troop: squad.troop, count: half }] };
}
