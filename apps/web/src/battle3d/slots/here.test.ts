import { CASTLE, GATE } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster, slotRules } from "../data";
import { sampleBands, sampleLeaders } from "../sample";
import { type Camped, placeHere, releaseHere, standingsHere } from "./here";

describe("an army on this device", () => {
  const known = roster();
  const about = { known, leaders: sampleLeaders("volnytsia"), bands: [], barracks: 1 };
  const camped: Camped = { army: { kozak: 80, strilets: 36 }, holdings: {} };
  const count = (c: Camped) => {
    const { holders, gate } = standingsHere(c, about);
    return [...holders.flatMap((h) => h.here), ...gate].reduce((sum, s) => sum + s.count, 0);
  };
  const [captain, castle] = ["captain", CASTLE];

  it("stands as the server would put it", () => {
    const { holders, gate } = standingsHere(camped, about);
    expect(holders.map((h) => [h.id, h.most, h.here.length])).toEqual([
      [captain, slotRules.levels[0]?.hero, 3],
      [castle, slotRules.levels[0]?.castle, 0],
    ]);
    expect(gate).toEqual([]);
  });

  it("moves, and loses only those who are let go", () => {
    const [first, ...rest] = standingsHere(camped, about).holders[0]?.here ?? [];
    if (!first) throw new Error("nobody with the captain");
    const moved = placeHere(camped, { captain: rest, castle: [first] }, about);
    expect(standingsHere(moved, about).holders[1]?.here).toEqual([first]);
    expect(count(moved)).toBe(116);
    const gone = releaseHere(moved, { holder: castle, ...first }, about);
    expect(standingsHere(gone, about).holders[1]?.here).toEqual([]);
    expect(count(gone)).toBe(116 - first.count);
  });

  it("lets somebody at the gate go, and the recruits of a squad with a name but not the squad", () => {
    const crowd: Camped = { army: { kozak: 40 * 15 }, holdings: {} };
    const { gate } = standingsHere(crowd, about);
    expect(gate).toEqual([{ troop: "kozak", count: 40 }]);
    expect(standingsHere(releaseHere(crowd, { holder: GATE, troop: "kozak", count: 40 }, about), about).gate).toEqual(
      [],
    );

    const named = { ...about, bands: sampleBands.volnytsia };
    const kozaks = named.bands.find((b) => b.troop === "kozak");
    if (!kozaks) throw new Error("no kozaks with a name");
    const home = standingsHere({ army: { kozak: 5 }, holdings: {} }, named);
    const at = home.holders.find((h) => h.here.some((s) => s.band === kozaks.id));
    const squad = at?.here.find((s) => s.band === kozaks.id);
    if (!at || !squad) throw new Error("they stand nowhere");
    const less = releaseHere({ army: { kozak: 5 }, holdings: {} }, { holder: at.id, ...squad }, named);
    expect(less.army.kozak ?? 0).toBe(5 - (squad.count - kozaks.count));
  });
});
