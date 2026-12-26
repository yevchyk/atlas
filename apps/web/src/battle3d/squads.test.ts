import { type Army, type HolderView, type LeaderView, troopWorth } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster } from "./data";
import { everybody, marchOf, type OwnSquad, places, strongest, usualMarch, within } from "./squads";

const most = 12;

describe("a small army", () => {
  const { troops } = roster();
  const all = everybody({ kozak: 80, strilets: 36, vershnyk: 20 }, troops);
  const worth = (squads: typeof all) =>
    squads.reduce((sum, s) => sum + troopWorth(troops[s.troop] as (typeof troops)[string], s.count), 0);

  it("is never stronger than it may be, and has no room for anybody else", () => {
    const few = within(all, troops, 640);
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(all.length);
    expect(worth(few)).toBeLessThanOrEqual(640);
    expect(worth(few)).toBeGreaterThan(590);
    const left = all.filter((s) => !few.includes(s));
    for (const s of left) expect(worth([...few, s])).toBeGreaterThan(640);
  });

  it("leaves some fighters of one squad at home when three whole ones are too many, but never most of them", () => {
    const knights = everybody({ druzhynnyk: 80, polianytsia: 16, vytiaz: 12, luchnytsia: 68 }, troops);
    const few = within(knights, troops, 800);
    expect(new Set(few.map((s) => troops[s.troop]?.class)).size).toBe(3);
    expect(worth(few)).toBeLessThanOrEqual(800);
    const cut = few.filter((s) => s.count < (troops[s.troop]?.count ?? 0));
    expect(cut).toHaveLength(1);
    for (const s of cut) expect(s.count * 2).toBeGreaterThanOrEqual(troops[s.troop]?.count ?? 0);
  });

  it("takes a squad with a name whole or not at all", () => {
    const squads: OwnSquad[] = [
      { troop: "vytiaz", count: 12, band: "a" },
      { troop: "polianytsia", count: 16, band: "b" },
      { troop: "luchnytsia", count: 34, band: "c" },
    ];
    for (const limit of [400, 600, 770]) {
      for (const s of within(squads, troops, limit)) expect(squads).toContainEqual(s);
    }
  });

  it("has as many kinds of fighters in it as there is room for", () => {
    const kinds = new Set(within(all, troops, 850).map((s) => troops[s.troop]?.class));
    expect(kinds.size).toBe(3);
  });

  it("is nobody when even one squad is too strong", () => {
    expect(within(all, troops, 10)).toEqual([]);
  });
});

describe("the army a page offers to send", () => {
  const { troops } = roster();

  it("leaves a handful at home, though it stays on the list", () => {
    const army = { kozak: 80, strilets: 36, vershnyk: 20, vedmid: 1, kruky: 3 };
    const sent = strongest(everybody(army, troops), troops, most);
    expect(sent.some((s) => s.troop === "kruky")).toBe(false);
    expect(everybody(army, troops).some((s) => s.troop === "kruky")).toBe(true);
  });

  it("is everybody when there are only a few", () => {
    expect(strongest(everybody({ kozak: 40, kruky: 3 }, troops), troops, most)).toHaveLength(2);
  });
});

describe("the places of a march", () => {
  const { troops } = roster();
  const army = { kozak: 95, strilets: 36, vershnyk: 20 };
  const all = everybody(army, troops);

  it("show the whole army, though not more squads go at once than there are places", () => {
    const crowd = everybody({ kozak: 4000 }, troops);
    expect(crowd.length).toBeGreaterThan(most);
    expect(crowd.reduce((sum, s) => sum + s.count, 0)).toBe(4000);
    expect(places(crowd, strongest(crowd, troops, most)).filter((p) => p.on)).toHaveLength(most);
  });

  it("never move while squads are called and left", () => {
    const keys = places(all, all).map((p) => p.key);
    expect(new Set(keys).size).toBe(all.length);
    const some = all.filter((_, i) => i % 2 === 0);
    const seats = places(all, some);
    expect(seats.map((p) => p.key)).toEqual(keys);
    expect(seats.map((p) => p.on)).toEqual(all.map((_, i) => i % 2 === 0));
    expect(seats.filter((p) => p.on).map((p) => p.squad)).toEqual(some);
    // Two alike: the second goes, the first stays at home, also when the page has chosen both itself.
    const twins = everybody({ kozak: 80 }, troops);
    expect(twins).toHaveLength(2);
    const both = places(twins, strongest(twins, troops, most)).map((p) => p.squad);
    expect(places(twins, both.slice(1)).map((p) => p.on)).toEqual([false, true]);
  });

  it("keep a squad that has changed since it was chosen, and one that is not at home any more", () => {
    const [first] = all as [OwnSquad];
    const fewer = { ...first, count: first.count - 1 };
    expect(places(all, [fewer]).filter((p) => p.on)).toEqual([expect.objectContaining({ squad: fewer })]);
    const gone: OwnSquad = { troop: "vedmid", count: 4 };
    const seats = places(all, [gone]);
    expect(seats).toHaveLength(all.length + 1);
    expect(seats.at(-1)).toMatchObject({ squad: gone, on: true });
  });
});

describe("who goes with a hero", () => {
  const { troops } = roster();
  const holder = (id: string, army: Army, more: Partial<HolderView> = {}): HolderView => ({
    ...{ id, most: 7, away: [] },
    here: Object.entries(army).map(([troop, count]) => ({ troop, count })),
    ...more,
  });
  const leader = (id: string, outUntil: string | null = null) => ({ id, outUntil }) as LeaderView;
  const names = (squads: readonly OwnSquad[]) => squads.map((s) => s.troop).sort();
  const army = {
    leaders: [leader("captain"), leader("healing", "2026-12-27T10:00:00Z"), leader("other")],
    holders: [
      holder("captain", { kozak: 40, strilets: 30 }),
      holder("healing", { vershnyk: 20 }),
      holder("other", { druzhynnyk: 30 }),
      holder("castle", { mavka: 12 }),
    ],
  };

  it("is their own army; the castle and whoever is healing lend theirs, another hero does not", () => {
    const march = marchOf(army, "captain", troops);
    expect(names(march.own)).toEqual(["kozak", "strilets"]);
    expect(names(march.lent)).toEqual(["mavka", "vershnyk"]);
    expect(march.most).toBe(7);
    expect(names(usualMarch(march, troops))).toEqual(["kozak", "strilets"]);
  });

  it("is the best of the lent when the hero has nobody", () => {
    const holders = [holder("captain", {}), holder("castle", { mavka: 12, kozak: 40 })];
    expect(names(usualMarch(marchOf({ leaders: [leader("captain")], holders }, "captain", troops), troops))).toEqual([
      "kozak",
      "mavka",
    ]);
  });

  it("is everybody at home when nobody can lead, but not those of a hero at a battle", () => {
    const [captain, ...rest] = army.holders as [HolderView, ...HolderView[]];
    const holders = [{ ...captain, away: [{ troop: "kozak", count: 5 }] }, ...rest];
    const { own, lent } = marchOf({ ...army, holders }, null, troops);
    expect(own).toEqual([]);
    expect(names(lent)).toEqual(["druzhynnyk", "mavka", "vershnyk"]);
  });

  it("comes in full squads, though a place may hold more, and a squad with a name comes first among equals", () => {
    const here = [
      { troop: "kozak", count: 100 },
      { troop: "kozak", count: 40, band: "b1" },
    ];
    const { own } = marchOf({ ...army, holders: [holder("captain", {}, { here })] }, "captain", troops);
    expect(own.map((s) => [s.band, s.count])).toEqual([
      ["b1", 40],
      [undefined, 40],
      [undefined, 40],
      [undefined, 20],
    ]);
  });
});
