import { readFileSync } from "node:fs";
import {
  duelRulesSchema,
  fieldMapSchema,
  fieldRulesSchema,
  fortRulesSchema,
  type SquadBand,
  troopListSchema,
  troopWorth,
} from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { champions, duelScenario, type Hosts } from "./duel";
import { castleGround } from "./fort";
import { findZones } from "./ground";
import { distance } from "./math";
import { startScenario } from "./scenario";
import { playField } from "./watch";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
const troops = Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]));
const context = { rules: fieldRulesSchema.parse(read("field.json")), troops };
const rules = duelRulesSchema.parse(read("duel.json"));
const map = fieldMapSchema.parse(read("fields/basiv-kut.json"));

const band = (id: string, name: string): SquadBand => ({ id, name, rank: 1, scars: 0, traits: [], drill: {} });
const worthOf = (squads: ReadonlyArray<{ troop: string; count?: number | undefined }>) =>
  squads.reduce((sum, s) => sum + (troops[s.troop] ? troopWorth(troops[s.troop] as never, s.count) : 0), 0);

const hosts = (over: Partial<Hosts> = {}): Hosts => {
  const ground = castleGround(map, { x: map.size / 2, y: map.size / 2 }, fortRulesSchema.parse(read("fort.json")));
  if (!ground) throw new Error("no ground");
  return {
    name: "Соломія",
    nation: "zona",
    hall: 2,
    castle: ground.castle,
    champions: champions({ stalker: 56, shukachka: 52, pes: 72, vepr: 5 }, [], troops),
    ...over,
  };
};

describe("a friendly battle beside a neighbour's town hall", () => {
  it("is fought by those who have a name first, then by one squad of every other kind", () => {
    const named = [
      { troop: "stalker", count: 20, band: band("b1", "Тихий видих") },
      { troop: "vepr", count: 3, band: band("b2", "Бурі ікла") },
    ];
    const list = champions({ stalker: 200, pes: 10, shukachka: 0, gone: 4 }, named, troops);
    expect(list.map((s) => [s.troop, s.band?.name])).toEqual([
      ["vepr", "Бурі ікла"],
      ["stalker", "Тихий видих"],
      ["pes", undefined],
    ]);
    expect(champions({}, [], troops)).toEqual([]);
  });

  it("brings as much as the guest has brought, whatever the neighbour has at home", () => {
    for (const worth of [260, 700, 2400]) {
      const { defender, attacker } = duelScenario(map, hosts(), { name: "Павло", worth }, rules, troops);
      const theirs = worthOf(defender.squads);
      expect(theirs).toBeGreaterThan(worth * 0.7);
      expect(theirs).toBeLessThan(worth * 1.3);
      expect(attacker).toMatchObject({ name: "Павло", squads: [] });
      expect(defender.name).toBe("Соломія");
    }
  });

  it("is an open battle on the streets: the town hall only stands there", () => {
    const made = duelScenario(map, hosts(), { name: "Павло", worth: 900 }, rules, troops);
    const squads = [{ troop: "kozak" }, { troop: "strilets" }, { troop: "vershnyk" }];
    const scenario = { ...made, attacker: { ...made.attacker, squads } };
    const { battle, grid } = startScenario(map, scenario, context, "duel", 7);
    expect(battle.siege).toBe(false);
    expect(battle.structures).toEqual([]);
    expect(grid.map.buildings.filter((b) => b.kind === "castle")).toHaveLength(1);
    const { attacker, defender } = grid.map.zones;
    // Closer to each other than on the streets around a lair.
    const usual = findZones(grid.map);
    expect(distance(attacker, defender)).toBeLessThan(usual ? distance(usual.attacker, usual.defender) - 2000 : 0);
    // Nobody waits behind walls: it comes to blows and to an end by itself.
    playField(battle, grid, context, 240, ["attacker", "defender"]);
    expect(battle.phase).toBe("over");
    expect(battle.squads.some((s) => s.kills > 0)).toBe(true);
  });

  it("is the same battle for everybody who counts it", () => {
    const once = () => duelScenario(map, hosts(), { name: "Павло", worth: 900 }, rules, troops);
    expect(once()).toEqual(once());
  });
});
