import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { troopClassIds, troopListSchema } from "../content/field";
import { veteranRulesSchema } from "../content/veterans";
import { createRng } from "../random/rng";
import { type Band, bandAfter, bandInBattle, type Deeds, earned, glory, nameBand, type SquadTale } from "./veterans";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const read = (file: string): unknown => JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
const rules = veteranRulesSchema.parse(read("veterans.json"));
const troops = troopListSchema.parse(read("troops.json"));

const nothing: Deeds = { bridge: 0, breaches: 0, monsters: 0, charges: 0, shot: 0, flank: 0, strain: 0, losses: 0 };
const tale = (more: Partial<Omit<SquadTale, "deeds">> = {}, deeds: Partial<Deeds> = {}): SquadTale => ({
  sent: 40,
  alive: 30,
  back: 35,
  kills: 20,
  won: true,
  ...more,
  deeds: { ...nothing, ...deeds },
});
const band: Band = {
  troop: "kozak",
  name: "Гірка сіль",
  count: 40,
  battles: 2,
  wins: 1,
  kills: 30,
  scars: 0,
  traits: [],
};

describe("veterans", () => {
  it("have names for every kind of troops, more than one player can use up", () => {
    for (const kind of troopClassIds) expect(new Set(rules.names[kind]).size).toBeGreaterThanOrEqual(7);
    expect(troops.every((t) => rules.names[t.class].length > 0)).toBe(true);
  });

  it("grow with battles: rank, losses, scars and traits", () => {
    const after = bandAfter(rules, band, tale({}, { bridge: 14 }));
    expect(after).toMatchObject({ count: 35, battles: 3, wins: 2, kills: 50, scars: 0, traits: ["bridge"] });
    expect(bandInBattle(rules, "b", after as Band)).toMatchObject({
      rank: 1,
      drill: { power: 3, steady: 5, defense: 2 },
    });
    expect(bandAfter(rules, band, tale({ alive: 24 }))?.scars).toBe(1);
    expect(bandAfter(rules, band, tale({ alive: 25 }))?.scars).toBe(0);
  });

  it("learn nothing by standing aside and are gone when the last one falls", () => {
    expect(bandAfter(rules, band, tale({ alive: 40, back: 40, kills: 0 }))).toEqual({ ...band, count: 40 });
    expect(bandAfter(rules, band, tale({ alive: 0, back: 20 }))).toBeNull();
  });

  it("earn a trait once, no more than they can carry, some only with a victory", () => {
    const deeds = { bridge: 20, breaches: 2, charges: 5, shot: 90 };
    expect(earned(rules, tale({}, deeds)).map((t) => t.id)).toEqual(["bridge", "breach", "onrush"]);
    expect(earned(rules, tale({}, deeds), ["bridge", "sharp"]).map((t) => t.id)).toEqual(["breach"]);
    expect(earned(rules, tale({}, { losses: 70 })).map((t) => t.id)).toEqual(["last"]);
    expect(earned(rules, tale({ won: false }, { losses: 70 }))).toEqual([]);
  });

  it("are named for what they did, not for being there", () => {
    expect(glory(rules, tale({ kills: 2 }))).toBe(0);
    expect(glory(rules, tale({ alive: 5 }))).toBe(0);
    expect(glory(rules, tale({ kills: 20 }, { bridge: 14 }))).toBeGreaterThan(glory(rules, tale({ kills: 25 })));
  });

  it("never share a name", () => {
    const taken: string[] = [];
    for (let i = 0; i < 30; i++) taken.push(nameBand(rules, "monster", taken, createRng(i)));
    expect(new Set(taken).size).toBe(30);
    expect(taken.every((n) => n.length <= 40)).toBe(true);
  });
});
