import type { BandView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster, veterans } from "./data";
import { byTheFire, toNextRank } from "./muster";

const known = roster();
const full = known.troops.kozak?.count ?? 0;
const band = (id: string, more: Partial<BandView> = {}): BandView => ({
  id,
  troop: "kozak",
  name: id,
  count: full,
  battles: 1,
  wins: 1,
  kills: 0,
  scars: 0,
  traits: [],
  battleId: null,
  ...more,
});

describe("squads by the fire", () => {
  it("tell how many battles are left until the next rank", () => {
    const [first, second] = veterans.ranks as [(typeof veterans.ranks)[number], (typeof veterans.ranks)[number]];
    expect(toNextRank(first.battles)).toBe(second.battles - first.battles);
    expect(toNextRank(1000)).toBeNull();
    const [one, legend] = byTheFire([band("a"), band("b", { battles: 1000 })], {}, known);
    expect(one?.now).toMatchObject({ sign: "rise" });
    expect(legend?.now).toEqual({ sign: "star", text: "Легенда" });
  });

  it("count every recruit once, and say how many are missing", () => {
    const list = byTheFire(
      [band("a", { count: full - 3 }), band("b", { count: full - 3 }), band("c", { count: full - 3 })],
      { kozak: 4 },
      known,
    );
    expect(list.map((s) => s.now.text)).toEqual(["+3 новачки", "+1 новачок", "Бракує 3"]);
    expect(list.every((s) => s.now.sign === "bandage")).toBe(true);
  });

  it("are at a battle before anything else", () => {
    const [one] = byTheFire([band("a", { count: 1, battleId: "x" })], { kozak: 40 }, known);
    expect(one?.now.sign).toBe("swords");
  });

  it("leave free places to those who may earn a name, one of every kind", () => {
    const army = { kozak: 3 * full, strilets: 30, vershnyk: 20, vedmid: 2 };
    const list = byTheFire([band("a")], army, known);
    expect(list).toHaveLength(3);
    expect(list.slice(1).every((s) => s.band === null)).toBe(true);
    expect(new Set(list.slice(1).map((s) => s.troop)).size).toBe(2);
    expect(byTheFire([band("a"), band("b"), band("c")], army, known)).toHaveLength(3);
    expect(byTheFire([], {}, known)).toEqual([]);
  });
});
