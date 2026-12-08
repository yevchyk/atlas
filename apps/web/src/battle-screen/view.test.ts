import { autoPlay, createBattle, defaultBattleRules, replaySteps, toRecord } from "@atlas/battle";
import { describe, expect, it } from "vitest";
import { abilityLibrary, sampleBattleInput } from "./sample";
import { applyEvent, type BattleView, type Cue, cueDuration, slotPosition, viewFromInput, viewFromState } from "./view";

function finishedBattle(seed: number) {
  const start = createBattle(sampleBattleInput(), seed, defaultBattleRules, abilityLibrary);
  return autoPlay(start, { a: "aggressive", b: "defensive" });
}

function playAll(view: BattleView, events: Parameters<typeof applyEvent>[1][]) {
  const cues: Cue[] = [];
  let current = view;
  for (const event of events) {
    const step = applyEvent(current, event);
    current = step.view;
    if (step.cue) cues.push(step.cue);
  }
  return { view: current, cues };
}

describe("battle screen view", () => {
  it("starts with full stacks and no statuses", () => {
    const view = viewFromInput(sampleBattleInput());
    expect(view.units.a1).toMatchObject({ side: "a", count: 6, hpLeft: view.units.a1?.hpMax, statuses: [] });
    expect(view.units.b2?.temporary).toBe(true);
    expect(view.winner).toBeNull();
  });

  it("ends where the engine ends when the whole log is played", () => {
    for (const seed of [1, 42, 777]) {
      const end = finishedBattle(seed);
      const { view, cues } = playAll(viewFromInput(end.input), end.log);
      const truth = viewFromState(end);
      expect(view.winner).toBe(end.result?.winner);
      for (const [id, unit] of Object.entries(truth.units)) {
        expect(view.units[id]?.hpLeft, `${seed}:${id}`).toBe(unit.hpLeft);
        expect(view.units[id]?.count, `${seed}:${id}`).toBe(unit.count);
        if (unit.count > 0) expect([...(view.units[id]?.statuses ?? [])].sort()).toEqual([...unit.statuses].sort());
      }
      expect(cues.at(-1)?.kind).toBe("end");
      expect(cues.some((c) => c.kind === "attack")).toBe(true);
      expect(cues.some((c) => c.kind === "damage")).toBe(true);
    }
  });

  it("plays a replay step by step to the same end", () => {
    const end = finishedBattle(42);
    const steps = replaySteps(toRecord(end));
    let view = viewFromInput(end.input);
    for (const step of steps) view = playAll(view, step.events).view;
    expect(view).toEqual(playAll(viewFromInput(end.input), end.log).view);
  });

  it("does not change the view it is given", () => {
    const view = viewFromInput(sampleBattleInput());
    const before = structuredClone(view);
    applyEvent(view, { type: "damage", unit: "a1", amount: 50, killed: 1, hpLeft: 10 });
    expect(view).toEqual(before);
  });

  it("counts creatures from the HP a damage event leaves", () => {
    const view = viewFromInput(sampleBattleInput());
    const perCreature = view.units.a1?.hpPerCreature ?? 0;
    const { view: hit, cue } = applyEvent(view, {
      type: "damage",
      unit: "a1",
      amount: perCreature + 1,
      killed: 1,
      hpLeft: perCreature * 5 - 1,
    });
    expect(hit.units.a1?.count).toBe(5);
    expect(cue).toEqual({ kind: "damage", unit: "a1", amount: perCreature + 1, killed: 1 });
  });

  it("gives every cue a duration and every slot its own place", () => {
    const end = finishedBattle(7);
    for (const cue of playAll(viewFromInput(end.input), end.log).cues) expect(cueDuration(cue)).toBeGreaterThan(0);
    const places = new Set<string>();
    for (const side of ["a", "b"] as const)
      for (const row of ["front", "back"] as const)
        for (const slot of [0, 1, 2]) {
          const { x, y } = slotPosition(side, row, slot);
          places.add(`${x},${y}`);
        }
    expect(places.size).toBe(12);
    expect(slotPosition("a", "front", 0).x).toBeLessThan(slotPosition("b", "front", 0).x);
  });
});
