import { readFileSync } from "node:fs";
import type { FieldOrder } from "@atlas/battle/field";
import { fieldMapSchema, fieldRulesSchema, fieldScenarioSchema, troopListSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { LocalFieldGame } from "../game";
import { beginning, type Desk, follow, type Hint, lessonNow, lessons } from "./lessons";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../../content/battle/${path}`, import.meta.url), "utf8"));
const rules = fieldRulesSchema.parse(read("field.json"));
const context = { rules, troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])) };
const scenario = fieldScenarioSchema.parse(read("first.json"));
const map = fieldMapSchema.parse(read(`fields/${scenario.map}.json`));

/** A pupil who touches whatever glows, or one who never touches anything. */
function attend(seed: number, obedient = true, field = map, plan = scenario) {
  const game = new LocalFieldGame(field, plan, context, seed);
  const given: FieldOrder[] = [];
  let chosen: string[] = [];
  let aim: Desk["aim"] = null;
  let course = beginning;
  const heard: string[] = [];
  const desk = (): Desk => ({ view: game.view, side: game.side, context, chosen, aim, given });
  const order = (o: FieldOrder) => {
    expect(game.order(o), o.type).toBeNull();
    given.push(o);
  };
  const touch = (hint: Hint) => {
    if ("spell" in hint) {
      aim = hint.spell;
      return;
    }
    if ("strike" in hint) {
      const own = game.view.squads.find((s) => s.id === chosen[0]);
      order({ type: "attack", squads: chosen, target: own?.fighting ?? "nobody" });
      return;
    }
    const squad = game.view.squads.find((s) => s.id === hint.squad);
    if (!squad) throw new Error(`nobody called ${hint.squad}`);
    if (aim) {
      // Two giants would only get warm: the fire is shown on a crowd.
      expect(squad.maxHp / (context.troops[squad.troop]?.hp ?? 1) / 100, squad.name).toBeGreaterThan(8);
      order({ type: "cast", spell: aim, at: { x: squad.x, y: squad.y } });
      aim = null;
    } else if (squad.side === game.side) chosen = [squad.id];
    else order({ type: "attack", squads: chosen, target: squad.id });
  };
  game.start();
  let touches = 0;
  for (let guard = 0; guard < 2000 && game.phase !== "over"; guard++) {
    course = follow(course, desk());
    const now = lessonNow(course, desk());
    if (now && !heard.includes(now.id)) heard.push(now.id);
    if (now?.hold && obedient) {
      expect(now.touch, now.id).not.toBeNull();
      if (now.touch) touch(now.touch);
      touches += 1;
      continue;
    }
    game.advance(game.tickSeconds);
  }
  return { game, heard, touches };
}

describe("the first battle", () => {
  it("teaches everything once and is won by whoever does as told", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { game, heard, touches } = attend(seed);
      expect(game.view.winner, `seed ${seed}`).toBe("attacker");
      expect(heard, `seed ${seed}`).toEqual(lessons.map((l) => l.id));
      // Choose and attack three times, the hero, the fire and the enemy, a squad and the word to it.
      expect(touches).toBeLessThanOrEqual(11);
      // Three minutes, the pauses for reading included.
      expect(game.view.tick * game.tickSeconds, `seed ${seed}`).toBeLessThan(170);
    }
  });

  it("never asks for what cannot be done on a street of any length", () => {
    // The player's own street: the armies stand where the map lets them, often too far for the fire.
    const { zones: _, ...rest } = scenario;
    for (const id of ["rynok", "basiv-kut"]) {
      const field = fieldMapSchema.parse(read(`fields/${id}.json`));
      for (let seed = 1; seed <= 4; seed++) {
        const { game, heard } = attend(seed, true, field, { ...rest, map: id });
        expect(game.phase, `${id} ${seed}`).toBe("over");
        expect(heard, `${id} ${seed}`).toContain("alone");
      }
    }
  });

  it("does not stand still when there is nothing left to order with", () => {
    const game = new LocalFieldGame(map, scenario, context, 3);
    game.start();
    const desk: Desk = { view: game.view, side: game.side, context, chosen: [], aim: null, given: [] };
    const course = follow(beginning, desk);
    expect(lessonNow(course, desk)).toMatchObject({ id: "choose", hold: true });
    game.view.sides[game.side].points = 0;
    expect(lessonNow(course, desk)?.hold).toBe(false);
  });

  it("ends well even for somebody who only watches", () => {
    const { game, heard } = attend(3, false);
    expect(game.phase).toBe("over");
    expect(heard).toContain("choose");
  });
});
