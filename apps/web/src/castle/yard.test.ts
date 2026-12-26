import type { Balances, BuildingStatus, CastleBuildingsView, DwellingView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster, sources } from "../battle3d/data";
import {
  advised,
  affordable,
  byUrgency,
  comesAt,
  givesAt,
  goldCalls,
  nationHouses,
  stands,
  urgency,
  yardOf,
  yields,
} from "./yard";

const purse: Balances = { gold: 2000, wood: 12, ore: 5, mercury: 0, sulfur: 0, crystal: 0, gems: 0 };
const from = sources([]);
const known = roster([], []);
const estate = { places: 4, taken: 1 };

const house = (id: string, more: Partial<BuildingStatus>): BuildingStatus => ({
  id,
  name: id,
  description: id,
  level: 0,
  maxLevel: 3,
  construction: null,
  next: { level: 1, cost: { gold: 1000 }, minutes: 60, requires: {} },
  problem: null,
  missing: {},
  ...more,
});
const view = (buildings: BuildingStatus[], gold = 0): CastleBuildingsView => ({
  now: "2026-12-25T12:00:00Z",
  levels: {},
  buildings,
  income: { stored: { gold }, ready: { gold }, perDay: { gold: 500 }, caps: { gold: 2000 }, fullAt: null },
  recruits: [],
  market: { rate: 0, values: { gold: 1, wood: 50, ore: 50, crystal: 150 } },
  siege: { debuffUntil: null, shieldUntil: null },
});
const kurin = (more: Partial<DwellingView>): DwellingView => ({
  id: "kurin",
  level: 0,
  open: true,
  archived: false,
  cost: { gold: 1000, wood: 10 },
  stock: [{ troop: "kozak", perWeek: 56, ready: 0, most: 24, next: null }],
  ...more,
});
const yard = (buildings: BuildingStatus[], dwellings: DwellingView[] = [], gold = 0) =>
  yardOf({ view: view(buildings, gold), dwellings, estate, from, known, purse });

describe("the yard of a castle", () => {
  it("calls for the gold after three hours of income, and when nothing more fits in", () => {
    const income = view([]).income;
    expect(goldCalls({ ...income, ready: { gold: 40 } })).toBe(false);
    expect(goldCalls({ ...income, ready: { gold: 63 } })).toBe(true);
    expect(goldCalls({ ...income, ready: { gold: 20 }, caps: { gold: 20 } })).toBe(true);
    expect(goldCalls({ ...income, ready: { gold: 0 }, caps: {}, perDay: {} })).toBe(false);
  });

  it("tells why a house waits: other houses first, then busy masons, then the purse", () => {
    const [a, b, c, d] = yard([
      house("storage", { missing: { "town-hall": 2 }, problem: "requirements" }),
      house("market", { problem: "busy" }),
      house("infirmary", { next: { level: 1, cost: { gold: 1200, ore: 9 }, minutes: 60, requires: {} } }),
      house("town-hall", {
        level: 1,
        construction: { level: 2, startedAt: "2026-12-25T11:00:00Z", finishesAt: "2026-12-25T13:00:00Z" },
        problem: "already_building",
      }),
    ]);
    expect(a?.work?.stop).toMatchObject({ why: "needs", building: "town-hall", level: 2 });
    expect(b?.work?.stop).toEqual({ why: "busy", until: Date.parse("2026-12-25T13:00:00Z") });
    expect(c?.work?.stop).toEqual({ why: "lack", of: ["ore"] });
    expect(d?.work).toBeNull();
    expect(d?.works?.level).toBe(2);
  });

  it("promises nothing while the purse is not known", () => {
    const [h] = yardOf({ view: view([house("market", {})]), dwellings: [], estate, from, known, purse: null });
    expect(h && affordable(h)).toBe(false);
  });

  it("puts first what only waits to be taken and last what is finished", () => {
    const rows = yard(
      [
        house("infirmary", { level: 2, next: null, problem: "max_level" }),
        house("market", { problem: "busy" }),
        house("storage", {}),
        house("town-hall", { level: 1, next: null }),
      ],
      [kurin({ level: 1, stock: [{ troop: "kozak", perWeek: 56, ready: 5, most: 24, next: null }] })],
      200,
    );
    const order = [...rows].sort((x, y) => urgency(x) - urgency(y)).map((h) => h.id);
    expect(order).toEqual(["town-hall", "kurin", "storage", "market", "infirmary"]);
    expect(rows.filter(yields).map((h) => h.id)).toEqual(["town-hall", "kurin"]);
  });

  it("advises a house for fighters while there is none, then whatever costs least", () => {
    const cheap = house("storage", { next: { level: 1, cost: { gold: 300 }, minutes: 30, requires: {} } });
    const dear = house("market", { next: { level: 1, cost: { gold: 900, wood: 10 }, minutes: 60, requires: {} } });
    const { values } = view([]).market;
    expect(advised(yard([dear, cheap], [kurin({})]), values)).toEqual(["kurin", "storage", "market"]);
    expect(advised(yard([dear, cheap], [kurin({ level: 1 })]), values)).toEqual(["storage", "market", "kurin"]);
    const broken = house("infirmary", { level: 1, damaged: true, repairCost: { gold: 500 } });
    expect(advised(yard([cheap, broken]), values)).toEqual(["infirmary", "storage"]);
  });

  it("names what every level gives", () => {
    for (const id of [
      "town-hall",
      "storage",
      "market",
      "infirmary",
      "masonry",
      "barracks",
      "grove-dwelling-1",
      "iron-workshop-1",
    ]) {
      expect(givesAt(id, 1), id).toBeTruthy();
      expect(givesAt(id, 2), id).toBeTruthy();
    }
    const about = from.dwellings.find((d) => d.id === "kurin");
    if (!about) throw new Error("no kurin");
    const nameOf = (t: string) => known.troops[t]?.name ?? t;
    expect(comesAt(about, 1, nameOf)).toBe("60 бійців на тиждень");
    expect(comesAt(about, 2, nameOf)).toContain("ще й Характерник");
    expect(comesAt(about, 3, nameOf)).toBe("137 бійців на тиждень, ще й Козак Мамай");
    expect(givesAt("town-hall", 5)).toContain("20 місць");
  });

  it("has houses for fighters without a castle, those with somebody ready before the rest", () => {
    const ready = kurin({ level: 1, stock: [{ troop: "kozak", perWeek: 56, ready: 5, most: 24, next: null }] });
    const other = kurin({ id: "zimivnyk", cost: { gold: 9000 } });
    const houses = nationHouses({ dwellings: [other, ready], estate, from, known, purse });
    expect(houses.every((h) => h.fighters && h.gold === 0)).toBe(true);
    expect(byUrgency(houses)[0]).toMatchObject({ id: "kurin", men: [{ troop: "kozak", n: 5 }] });
  });

  it("builds nothing new without a free place, and asks for no work from what lies in the archive", () => {
    const den = kurin({ id: "wolf-den", level: 2, archived: true });
    const list = (taken: number) =>
      nationHouses({ dwellings: [kurin({}), den], estate: { places: 4, taken }, from, known, purse });
    const [free, lies] = list(3);
    expect(free && affordable(free)).toBe(true);
    expect(lies).toMatchObject({ archived: true, room: true, work: null, face: "wolf" });
    expect(lies && stands(lies)).toBe(false);
    const [full, waits] = list(4);
    expect(full?.work?.stop).toEqual({ why: "place" });
    expect(waits?.room).toBe(false);
    expect(
      byUrgency(
        [den, kurin({ level: 1 })].flatMap((d) => nationHouses({ dwellings: [d], estate, from, known, purse })),
      ).map((h) => h.id),
    ).toEqual(["kurin", "wolf-den"]);
  });
});
