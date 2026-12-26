import { troopWorth } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster } from "./data";
import { everybody, mostSquads, type OwnSquad, places, strongest, within } from "./squads";

describe("a small army", () => {
  const { troops } = roster();
  const all = strongest({ kozak: 80, strilets: 36, vershnyk: 20 }, troops);
  const worth = (squads: typeof all) =>
    squads.reduce((sum, s) => sum + troopWorth(troops[s.troop] as (typeof troops)[string], s.count), 0);

  it("is never stronger than it may be, and has no room for anybody else", () => {
    const few = within(all, troops, 700);
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(all.length);
    expect(worth(few)).toBeLessThanOrEqual(700);
    expect(worth(few)).toBeGreaterThan(650);
    const left = all.filter((s) => !few.includes(s));
    for (const s of left) expect(worth([...few, s])).toBeGreaterThan(700);
  });

  it("leaves some fighters of one squad at home when three whole ones are too many, but never most of them", () => {
    const knights = strongest({ druzhynnyk: 80, polianytsia: 24, vytiaz: 16, luchnytsia: 68 }, troops);
    const few = within(knights, troops, 770);
    expect(new Set(few.map((s) => troops[s.troop]?.class)).size).toBe(3);
    expect(worth(few)).toBeLessThanOrEqual(770);
    const cut = few.filter((s) => s.count < (troops[s.troop]?.count ?? 0));
    expect(cut).toHaveLength(1);
    for (const s of cut) expect(s.count * 2).toBeGreaterThanOrEqual(troops[s.troop]?.count ?? 0);
  });

  it("takes a squad with a name whole or not at all", () => {
    const squads: OwnSquad[] = [
      { troop: "vytiaz", count: 16, band: "a" },
      { troop: "polianytsia", count: 24, band: "b" },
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
    const sent = strongest(army, troops);
    expect(sent.some((s) => s.troop === "kruky")).toBe(false);
    expect(everybody(army, troops).some((s) => s.troop === "kruky")).toBe(true);
  });

  it("is everybody when there are only a few", () => {
    expect(strongest({ kozak: 40, kruky: 3 }, troops)).toHaveLength(2);
  });
});

describe("the places of a march", () => {
  const { troops } = roster();
  const army = { kozak: 95, strilets: 36, vershnyk: 20 };
  const all = everybody(army, troops);

  it("show the whole army, though not more than twelve squads go at once", () => {
    const crowd = everybody({ kozak: 4000 }, troops);
    expect(crowd.length).toBeGreaterThan(mostSquads);
    expect(crowd.reduce((sum, s) => sum + s.count, 0)).toBe(4000);
    expect(places(crowd, strongest({ kozak: 4000 }, troops)).filter((p) => p.on)).toHaveLength(mostSquads);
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
    const both = places(twins, strongest({ kozak: 80 }, troops)).map((p) => p.squad);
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
