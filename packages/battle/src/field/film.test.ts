import { readFileSync } from "node:fs";
import { fieldMapSchema, fieldRulesSchema, fieldScenarioSchema, troopListSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { type FieldFrame, filmFor, frameView, shoot } from "./film";
import { startScenario } from "./scenario";
import type { FieldBattle } from "./types";
import { playField, viewField } from "./watch";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
const troops = Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]));
const context = { rules: fieldRulesSchema.parse(read("field.json")), troops };
const siege = fieldScenarioSchema.parse(read("scenarios/basiv-kut-siege.json"));
const map = fieldMapSchema.parse(read(`fields/${siege.map}.json`));

describe("the film of a battle", () => {
  const { battle, grid } = startScenario(map, siege, context, "film", 11);
  const film: FieldFrame[] = [];
  const states: FieldBattle[] = [];
  playField(battle, grid, context, 45, ["attacker", "defender"], () => {
    film.push(shoot(battle));
    states.push(structuredClone(battle));
    return undefined;
  });

  it("puts everybody back where they stood", () => {
    const now = viewField(battle, "defender");
    for (const [i, frame] of film.entries()) {
      const [then, was] = [frameView(now, frame), states[i] as FieldBattle];
      expect(then.tick).toBe(was.tick);
      for (const [k, s] of then.squads.entries()) {
        const real = was.squads[k] as FieldBattle["squads"][number];
        expect([s.id, s.status, s.dir, s.fighting]).toEqual([real.id, real.status, real.dir, real.fighting]);
        expect(Math.abs(s.x - real.x) + Math.abs(s.y - real.y)).toBeLessThan(20);
        expect(Math.abs(s.hp - real.hp)).toBeLessThanOrEqual(real.maxHp / 1000 + 1);
      }
    }
  });

  it("begins after the tick the player has seen", () => {
    expect(filmFor(film, battle, "attacker", 40).map((f) => f.tick)).toEqual([41, 42, 43, 44, 45]);
  });

  it("keeps the secret of traps that have not gone off", () => {
    const hidden = battle.structures.filter((t) => t.kind === "trap" && t.side === "defender" && !t.spent).length;
    const view = viewField(battle, "attacker");
    const [first] = filmFor(film, battle, "attacker", 0);
    expect(first?.walls).toHaveLength(battle.structures.length - hidden);
    expect(first?.walls).toHaveLength(view.structures.length);
    expect(JSON.stringify(first)).not.toMatch(/order|way|doctrine/);
  });

  it("is short enough to be kept for every battle", () => {
    expect(JSON.stringify(film).length / film.length).toBeLessThan(1500);
  });
});
