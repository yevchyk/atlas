import {
  castleGround,
  type FieldEvent,
  militiaOf,
  nightScenario,
  playAlone,
  prepareField,
  readyFort,
  scenarioMap,
} from "@atlas/battle/field";
import { crowdOf, lastNight } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { firstBattle, fortRules, loadMap, nightRules, roster } from "./data";
import { WatchedFieldGame } from "./game";

const { context, troops } = roster([], []);

/** A night at a small castle, with walls or without. */
async function night(walled: boolean) {
  const map = await loadMap(firstBattle.map);
  const ground = castleGround(map, { x: map.size / 2, y: map.size / 2 }, fortRules);
  if (!ground) throw new Error("no room for a castle");
  const grid = prepareField(scenarioMap(map, ground));
  const hold = {
    ...ground,
    mapId: map.id,
    owner: "Замок",
    nation: "volnytsia" as const,
    townHall: 1,
    pieces: walled ? readyFort(grid, ground.castle, ground.zones.attacker, fortRules, 1) : [],
    garrison: [],
    militia: militiaOf("volnytsia", 1, fortRules, troops),
    doctrine: "defensive" as const,
  };
  const crowd = crowdOf(lastNight(Date.UTC(2026, 11, 26), nightRules), 0, nightRules, troops);
  return { map, scenario: nightScenario(hold, crowd, nightRules.format, fortRules) };
}

describe("a night that is only looked at", () => {
  for (const walled of [false, true])
    it(`begins a moment before the first blow and ends as it did ${walled ? "at the walls" : "without walls"}`, async () => {
      const { map, scenario } = await night(walled);
      const game = new WatchedFieldGame(map, scenario, context, 7);
      expect(game.view.phase).toBe("fight");
      expect(game.view.squads.every((s) => s.kills === 0 && !s.fighting)).toBe(true);

      const seen: FieldEvent[][] = [];
      game.onTick = (_, events) => seen.push(events);
      for (let i = 0; i < 240 && game.phase !== "over"; i++) game.advance(game.tickSeconds);
      const met = seen.findIndex((events) => events.some((e) => e.type === "hit" || e.type === "clash"));
      expect(met).toBeGreaterThanOrEqual(0);
      expect(met).toBeLessThanOrEqual(3);

      const alone = playAlone(map, scenario, context, "night", 7);
      let step = alone.next();
      while (!step.done) step = alone.next();
      const told = step.value;
      expect(game.view.winner).toBe(told.winner);
      expect(game.view.tick).toBe(told.tick);
      expect(game.view.squads.map((s) => s.kills)).toEqual(told.squads.map((s) => s.kills));
    });
});
