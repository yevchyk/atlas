import { autoPlay, createBattle, defaultBattleRules } from "@atlas/battle";
import { abilitySchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { abilityLibrary, abilityName, sampleBattleInput } from "./sample";

describe("sample battle (Lab and replays)", () => {
  it("uses the ability library from content, every entry valid and unique", () => {
    expect(abilityLibrary.length).toBeGreaterThan(0);
    for (const ability of abilityLibrary) expect(abilitySchema.safeParse(ability).success).toBe(true);
    const ids = abilityLibrary.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("names abilities from content and falls back to the id", () => {
    const rally = abilityLibrary.find((a) => a.id === "rally");
    expect(rally).toBeDefined();
    expect(abilityName("rally")).toBe(rally?.name);
    expect(abilityName("no-such-ability")).toBe("no-such-ability");
  });

  it("builds two squads whose abilities all exist in the library", () => {
    const input = sampleBattleInput();
    const known = new Set(abilityLibrary.map((a) => a.id));
    const hero = input.sides.a.hero;
    expect(hero?.ability && known.has(hero.ability)).toBe(true);
    for (const side of [input.sides.a, input.sides.b]) {
      expect(side.units.length).toBeGreaterThan(0);
      for (const unit of side.units) for (const ability of unit.abilities ?? []) expect(known).toContain(ability);
    }
  });

  it("gives every unit its own id and its own place", () => {
    const { sides } = sampleBattleInput();
    const units = [...sides.a.units, ...sides.b.units];
    expect(new Set(units.map((u) => u.id)).size).toBe(units.length);
    for (const side of [sides.a, sides.b]) {
      const places = side.units.map((u) => `${u.row}:${u.slot}`);
      expect(new Set(places).size).toBe(places.length);
    }
  });

  it("passes the battle context through", () => {
    expect(sampleBattleInput().context).toEqual({});
    expect(sampleBattleInput({ terrain: "forest", weather: "rain" }).context).toEqual({
      terrain: "forest",
      weather: "rain",
    });
  });

  it("returns a fresh input each time, so a Lab battle cannot change the next one", () => {
    const first = sampleBattleInput();
    const front = first.sides.a.units[0];
    if (front) front.count = 1;
    first.sides.b.units.pop();
    const second = sampleBattleInput();
    expect(second.sides.a.units[0]?.count).toBe(6);
    expect(second.sides.b.units).toHaveLength(2);
  });

  it("plays to the end the same way for the same seed", () => {
    const play = (seed: number) =>
      autoPlay(createBattle(sampleBattleInput(), seed, defaultBattleRules, abilityLibrary), {
        a: "aggressive",
        b: "defensive",
      });
    const once = play(42);
    expect(once.result).not.toBeNull();
    expect(once.log.at(-1)).toMatchObject({ type: "battle_end" });
    expect(play(42)).toEqual(once);
  });
});
