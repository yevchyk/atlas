import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Troop, troopListSchema } from "../content/field";
import { slotRulesSchema } from "../content/slots";
import {
  GATE,
  type Holdings,
  type Muster,
  moveSquad,
  type PlaceRules,
  type Places,
  regroup,
  roomFor,
  sendOff,
  settle,
  slotSize,
  slotsAt,
  splitSquad,
  squadsOnField,
} from "./slots";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}.json`, import.meta.url), "utf8"));
const rules = slotRulesSchema.parse(read("slots"));
const troops: Record<string, Troop> = Object.fromEntries(troopListSchema.parse(read("troops")).map((t) => [t.id, t]));

/** Forty kozaks and sixty wolves make a full squad here. */
const size = (troop: string) => ({ kozak: 40, wolf: 60, bear: 3 })[troop] ?? 10;
const muster = (over: Partial<Muster> = {}): Muster => ({
  army: {},
  bands: [],
  most: { captain: 2, castle: 2 },
  size,
  battles: new Set(),
  ...over,
});
const known: Holdings = { captain: { here: [] }, castle: { here: [] } };
const counts = (h: Holdings, id: string) => (h[id]?.here ?? []).map((s) => [s.troop, s.count]);

describe("places for squads", () => {
  it("starts with seven for a hero and for the castle, and the building gives more", () => {
    expect(slotsAt(rules, 1)).toEqual({ hero: 7, castle: 7 });
    expect(slotsAt(rules, 5).hero).toBeGreaterThan(7);
    expect(slotsAt(rules, 99)).toEqual(slotsAt(rules, rules.levels.length));
    expect(slotRulesSchema.safeParse({ ...rules, levels: [...rules.levels].reverse() }).success).toBe(false);
  });

  it("gives the first army to a new hero, and newcomers to the castle", () => {
    const start = settle({}, muster({ army: { kozak: 80, wolf: 10 } }));
    expect(counts(start.holdings, "captain")).toEqual([
      ["kozak", 40],
      ["kozak", 40],
    ]);
    expect(counts(start.holdings, "castle")).toEqual([["wolf", 10]]);
    const later = settle(known, muster({ army: { kozak: 30 } }));
    expect(counts(later.holdings, "castle")).toEqual([["kozak", 30]]);
  });

  it("fills up those of their kind first, then free places, and the rest wait at the gate", () => {
    const kept: Holdings = { captain: { here: [{ troop: "kozak", count: 25 }] }, castle: { here: [] } };
    const { holdings, gate } = settle(kept, muster({ army: { kozak: 45, wolf: 61, bear: 4 } }));
    expect(counts(holdings, "castle")).toEqual([
      ["bear", 3],
      ["wolf", 60],
    ]);
    expect(counts(holdings, "captain")).toEqual([
      ["kozak", 40],
      ["kozak", 5],
    ]);
    expect(gate).toEqual([
      { troop: "bear", count: 1 },
      { troop: "wolf", count: 1 },
    ]);
  });

  it("changes nothing the second time and never loses anybody", () => {
    const m = muster({
      army: { kozak: 95, wolf: 70, bear: 2 },
      bands: [{ id: "b1", troop: "kozak", count: 12 }],
      most: { captain: 2, "hero-2": 1, castle: 3 },
    });
    const once = settle({}, m);
    expect(settle(once.holdings, m)).toEqual(once);
    const all = [...Object.values(once.holdings).flatMap((h) => h.here), ...once.gate];
    const of = (troop: string) => all.filter((s) => s.troop === troop).reduce((n, s) => n + s.count, 0);
    expect([of("kozak"), of("wolf"), of("bear")]).toEqual([95 + 12, 70, 2]);
    expect(all.filter((s) => s.band === "b1")).toHaveLength(1);
  });

  it("lets the fallen go and keeps the others where they stood", () => {
    const kept: Holdings = {
      captain: { here: [{ troop: "wolf", count: 60 }] },
      castle: { here: [{ troop: "kozak", count: 40 }] },
    };
    const { holdings } = settle(kept, muster({ army: { kozak: 7 } }));
    expect(counts(holdings, "captain")).toEqual([]);
    expect(counts(holdings, "castle")).toEqual([["kozak", 7]]);
  });

  it("a hero who is gone leaves their people to the castle", () => {
    const kept: Holdings = { ...known, old: { here: [{ troop: "wolf", count: 20 }] } };
    expect(counts(settle(kept, muster({ army: { wolf: 20 } })).holdings, "castle")).toEqual([["wolf", 20]]);
  });
});

describe("a battle", () => {
  const home: Holdings = {
    captain: {
      here: [
        { troop: "kozak", count: 40 },
        { troop: "kozak", count: 20, band: "b1" },
      ],
    },
    castle: { here: [{ troop: "wolf", count: 50 }] },
  };

  it("takes squads of the hero and of the castle, and keeps their places", () => {
    const sent = sendOff(home, { leader: "captain", battle: "x" }, [
      { troop: "kozak", count: 20, band: "b1" },
      { troop: "wolf", count: 30 },
    ]);
    expect(counts(sent as Holdings, "captain")).toEqual([["kozak", 40]]);
    expect(counts(sent as Holdings, "castle")).toEqual([["wolf", 20]]);
    expect(sent?.captain?.away?.squads).toHaveLength(2);
    // While they are away newcomers go to the castle only, and nobody is given to the hero.
    const m = muster({ army: { kozak: 40, wolf: 20, bear: 3 }, battles: new Set(["x"]) });
    const meanwhile = settle(sent as Holdings, m);
    expect(counts(meanwhile.holdings, "captain")).toEqual([["kozak", 40]]);
    expect(roomFor(meanwhile.holdings, "kozak", m)).toBe(0);
    expect(counts(meanwhile.holdings, "castle")).toContainEqual(["bear", 3]);
    // It is over: those who are left come back to their hero.
    const after = settle(meanwhile.holdings, { ...m, army: { kozak: 40, wolf: 45, bear: 3 }, battles: new Set() });
    expect(after.holdings.captain?.away).toBeUndefined();
    expect(after.holdings.captain?.here).toHaveLength(2);
  });

  it("refuses those who are not there", () => {
    const go = { leader: "captain", battle: "x" };
    expect(sendOff(home, go, [{ troop: "bear", count: 1 }])).toBeNull();
    expect(sendOff(home, go, [{ troop: "kozak", count: 61 }])).toBeNull();
    expect(sendOff(home, go, [{ troop: "kozak", count: 5, band: "b2" }])).toBeNull();
    // A squad with a name is not taken for nameless ones.
    expect(
      sendOff(home, go, [
        { troop: "kozak", count: 40 },
        { troop: "kozak", count: 5 },
      ]),
    ).toBeNull();
    expect(home.captain?.here).toHaveLength(2);
  });

  it("takes from another hero only when that one lends", () => {
    const two = { ...home, "hero-2": { here: [{ troop: "bear", count: 3 }] } };
    const go = { leader: "captain", battle: "x" };
    expect(sendOff(two, go, [{ troop: "bear", count: 3 }])).toBeNull();
    const sent = sendOff(two, { ...go, lenders: ["hero-2"] }, [{ troop: "bear", count: 3 }]);
    expect(sent?.["hero-2"]?.here).toEqual([]);
    expect(sent?.captain?.away?.squads).toEqual([{ troop: "bear", count: 3 }]);
  });

  it("without a hero takes from everybody at home", () => {
    const two = { ...home, "hero-2": { here: [], away: { battle: "y", squads: [] } } };
    const sent = sendOff(two, { leader: null, battle: "x" }, [{ troop: "kozak", count: 40 }]);
    expect(sent?.captain?.here).toHaveLength(1);
    expect(sent?.captain?.away).toBeUndefined();
  });
});

describe("when a place takes as many as come", () => {
  const open = slotSize(troops, { oneSquad: false });
  const full = troops.kozak?.count as number;

  it("holds all of a kind in one place, and still sends full squads to the field", () => {
    const { holdings, gate } = settle(known, muster({ army: { kozak: 500 }, size: open }));
    expect(counts(holdings, "castle")).toEqual([["kozak", 500]]);
    expect(gate).toEqual([]);
    const field = squadsOnField([{ troop: "kozak", count: full * 2 + 5 }], troops);
    expect(field.map((s) => s.count)).toEqual([full, full, 5]);
    expect(sendOff(holdings, { leader: "captain", battle: "x" }, field)?.castle?.here[0]?.count).toBe(
      500 - full * 2 - 5,
    );
  });

  it("cuts them back into squads when the rule changes, and loses nobody", () => {
    const heap: Holdings = { ...known, castle: { here: [{ troop: "kozak", count: 100 }] } };
    const { holdings, gate } = settle(heap, muster({ army: { kozak: 100 } }));
    expect([...(holdings.castle?.here ?? []), ...(holdings.captain?.here ?? []), ...gate].map((s) => s.count)).toEqual([
      40, 40, 20,
    ]);
  });
});

describe("the player's hands", () => {
  const places: Places = {
    captain: [{ troop: "kozak", count: 30 }],
    castle: [
      { troop: "kozak", count: 25, band: "b1" },
      { troop: "wolf", count: 9 },
    ],
    [GATE]: [{ troop: "bear", count: 3 }],
  };
  const rules: PlaceRules = { free: (id) => 3 - (places[id]?.length ?? 0), locked: () => false, size };

  it("moves to a free place, joins those of a kind, swaps the others", () => {
    const moved = moveSquad(places, { holder: "castle", at: 1 }, { holder: "captain", at: 1 }, rules);
    expect(moved?.captain).toHaveLength(2);
    expect(moved?.castle).toHaveLength(1);
    const joined = moveSquad(places, { holder: "castle", at: 0 }, { holder: "captain", at: 0 }, rules);
    expect(joined?.captain).toEqual([{ troop: "kozak", count: 40, band: "b1" }]);
    expect(joined?.castle?.[0]).toEqual({ troop: "kozak", count: 15 });
    const swapped = moveSquad(places, { holder: GATE, at: 0 }, { holder: "castle", at: 1 }, rules);
    expect(swapped?.castle?.[1]).toEqual({ troop: "bear", count: 3 });
    expect(swapped?.[GATE]).toEqual([{ troop: "wolf", count: 9 }]);
  });

  it("does not move where there is no room, nor to the gate", () => {
    expect(
      moveSquad(places, { holder: "castle", at: 1 }, { holder: "captain", at: 1 }, { ...rules, free: () => 0 }),
    ).toBeNull();
    expect(moveSquad(places, { holder: "castle", at: 1 }, { holder: GATE, at: 1 }, rules)).toBeNull();
    expect(moveSquad(places, { holder: "castle", at: 1 }, { holder: "castle", at: 1 }, rules)).toBeNull();
  });

  it("does not send a full squad to the gate for a few of the same kind", () => {
    const crowd: Places = { castle: [{ troop: "kozak", count: 40 }], [GATE]: [{ troop: "kozak", count: 2 }] };
    expect(moveSquad(crowd, { holder: GATE, at: 0 }, { holder: "castle", at: 0 }, rules)).toBeNull();
  });

  it("divides a nameless squad when there is a free place", () => {
    expect(splitSquad(places, { holder: "castle", at: 1 }, rules)?.castle?.map((s) => s.count)).toEqual([25, 5, 4]);
    expect(splitSquad(places, { holder: "castle", at: 0 }, rules)).toBeNull();
    expect(splitSquad(places, { holder: "castle", at: 1 }, { ...rules, free: () => 0 })).toBeNull();
  });

  it("takes from a hero who is away and gives them nobody", () => {
    const away: PlaceRules = { ...rules, locked: (id) => id === "captain" };
    const [captain, castle] = [
      { holder: "captain", at: 0 },
      { holder: "castle", at: 1 },
    ];
    expect(moveSquad(places, castle, captain, away)).toBeNull();
    expect(moveSquad(places, captain, castle, away)).toBeNull();
    expect(moveSquad(places, captain, { holder: "castle", at: 2 }, away)?.castle).toHaveLength(3);
    expect(splitSquad(places, captain, away)).toBeNull();
    const kept: Holdings = {
      captain: { here: [{ troop: "kozak", count: 30 }], away: { battle: "x", squads: [] } },
      castle: { here: [] },
    };
    const wanted = [
      { troop: "bear", count: 3 },
      { troop: "kozak", count: 5 },
      { troop: "kozak", count: 5 },
    ];
    const next = regroup(kept, { captain: wanted, castle: wanted });
    expect(next.captain?.here).toEqual([{ troop: "kozak", count: 5 }]);
    expect(next.captain?.away?.battle).toBe("x");
    expect(next.castle?.here).toEqual(wanted);
    expect(regroup(kept, {})).toEqual(kept);
  });
});
