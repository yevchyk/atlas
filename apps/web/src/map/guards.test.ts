import { type Guard, seededGuard, toldAt } from "@atlas/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getMet,
  guardCode,
  guardRules,
  guardsOf,
  guardWords,
  lostOf,
  MOST_STRENGTH,
  meetGuard,
  readCode,
  taken,
  tallyOf,
} from "./guards";
import type { Landmark } from "./landmarks";

/** A Monday morning, a moment before the news of the city are told. */
const now = Date.UTC(2026, 11, 21, 8, 10);
const sight = (name: string, kind = "museum"): Landmark => ({
  id: `${name}|50.620|26.250`,
  name,
  kind,
  at: { lat: 50.62, lng: 26.25 },
});
const zona: Guard = { nation: "zona", strength: 4 };
const own: Guard = { nation: "volnytsia", strength: 2 };

describe("the guard of the city on a phone", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("believes the eyes first, then the news, then the week", () => {
    const [a, b, c] = [sight("Музей міста"), sight("Музей бурштину"), sight("Музей скла")];
    const news = new Map<string, Guard | null>([
      [a.id, own],
      [b.id, null],
    ]);
    const all = guardsOf(
      [a, b, c, sight("Меморіал"), sight("Лис", "art")],
      news,
      { [a.id]: { guard: zona, at: now } },
      now,
    );
    expect([...all.keys()]).toEqual([a.id, b.id, c.id]);
    expect(all.get(a.id)).toEqual(zona);
    expect(all.get(b.id)).toBeNull();
    expect(all.get(c.id)).toEqual(seededGuard(c.id, now, guardRules));
    // The news have caught up: the phone does not insist on what it once saw.
    const later = toldAt(now, guardRules);
    expect(guardsOf([a], news, { [a.id]: { guard: zona, at: now } }, later).get(a.id)).toEqual(own);
  });

  it("remembers what was seen until the news tell it, and forgets the rest", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    meetGuard("a", zona, false, now);
    meetGuard("b", null, false, now + 1000);
    expect(Object.keys(getMet())).toEqual(["a", "b"]);
    meetGuard("c", own, false, toldAt(now + 1000, guardRules) + 1);
    expect(Object.keys(getMet())).toEqual(["c"]);
    store.set("atlas.guards", "not a memory");
    expect(getMet()).toEqual({});
  });

  it("tells once that somebody has changed the guard this player had put", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    const [mine, seen, still] = [sight("Музей міста"), sight("Музей скла"), sight("Музей бурштину")];
    meetGuard(mine.id, own, true, now);
    meetGuard(seen.id, own, false, now);
    meetGuard(still.id, own, true, now);
    const later = new Map([mine, seen].map((s) => [s.id, zona as Guard | null])).set(still.id, own);
    const lost = lostOf([mine, seen, still], later, "volnytsia");
    expect(lost).toEqual([{ place: mine, guard: zona }]);
    expect(lostOf([mine, seen, still], later, "volnytsia")).toEqual([]);
    expect(lostOf([still], new Map([[still.id, null]]), "volnytsia")).toEqual([{ place: still, guard: null }]);
  });

  it("knows a sight that has been taken from one that has only been worn", () => {
    expect(taken({ before: zona, after: own })).toBe(true);
    expect(taken({ before: null, after: own })).toBe(true);
    expect(taken({ before: own, after: { ...own, strength: 3 } })).toBe(true);
    expect(taken({ before: zona, after: { ...zona, strength: 3 } })).toBe(false);
    expect(taken({ before: zona, after: zona })).toBe(false);
    expect(taken({ before: { ...zona, strength: 1 }, after: null })).toBe(false);
  });

  it("offers one thing to do, and only to whoever is there", () => {
    const act = (guard: Guard | null, near: boolean, left = 3) => guardWords(guard, "volnytsia", near, left).act;
    expect([act(zona, true), act(null, true), act(own, true)]).toEqual(["change", "stand", "raise"]);
    expect([act(zona, false), act(null, false), act(own, false)]).toEqual([null, null, null]);
    expect(act({ ...own, strength: MOST_STRENGTH }, true)).toBeNull();
    // Whoever has stood enough today can still fight.
    expect([act(zona, true, 0), act(null, true, 0), act(own, true, 0)]).toEqual(["change", null, null]);
  });

  it("goes into the name of an icon and back", () => {
    expect(guardCode(zona, "volnytsia")).toBe("zona");
    expect(guardCode(own, "volnytsia")).toBe("volnytsia!");
    expect(guardCode(null, "volnytsia")).toBe("");
    expect(readCode("volnytsia!")).toEqual({ nation: "volnytsia", own: true });
    expect(readCode("zona")).toEqual({ nation: "zona", own: false });
    for (const strange of ["", "wild", "zona4"]) expect(readCode(strange)).toBeNull();
  });

  it("counts whose the city is and knows the closest sight of each side", () => {
    const here = { lat: 50.62, lng: 26.25 };
    const [far, near, mine, free] = ["Театр", "Музей міста", "Музей скла", "Вежа"].map((name, i) => ({
      ...sight(name),
      at: { lat: here.lat, lng: here.lng + 0.01 - i * 0.002 },
    })) as [Landmark, Landmark, Landmark, Landmark];
    const guards = new Map([
      [far.id, zona],
      [near.id, zona],
      [mine.id, own],
      [free.id, null],
    ]);
    const all = [sight("Лис", "art"), free, far, mine, near];
    expect(tallyOf(all, guards, here).map((h) => [h.nation, h.count, h.nearest.name])).toEqual([
      ["zona", 2, near.name],
      ["volnytsia", 1, mine.name],
      [null, 1, free.name],
    ]);
    expect(tallyOf(all, new Map(), here)).toEqual([]);
  });
});
