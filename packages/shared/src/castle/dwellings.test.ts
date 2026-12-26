import { describe, expect, it } from "vitest";
import type { TroopDwelling } from "../content/dwellings";
import {
  type DwellingState,
  dwellingCost,
  dwellingStock,
  newDwelling,
  raiseDwelling,
  takeFromDwelling,
} from "./dwellings";

const hour = 3_600_000;
const kurin: TroopDwelling = {
  id: "kurin",
  name: "Курінь",
  nation: "volnytsia",
  about: "Хата.",
  needsCard: false,
  cost: [{ gold: 1000 }, { gold: 2500 }],
  holdsDays: 3,
  fighters: [
    { troop: "kozak", share: [100, 80], perWeek: [56, 84] },
    { troop: "kharakternyk", share: [0, 20], perWeek: [0, 14] },
  ],
};
const start = 1_800_000_000_000;
const fresh: DwellingState = { level: 1, since: { kozak: start, kharakternyk: start } };
const of = (state: DwellingState, now: number, troop = "kozak") => {
  const found = dwellingStock(kurin, state, now).find((s) => s.troop === troop);
  if (!found) throw new Error(troop);
  return found;
};

describe("fighters of a faction building", () => {
  it("come one by one with time", () => {
    expect(of(fresh, start).ready).toBe(0);
    expect(of(fresh, start + 3 * hour - 1).ready).toBe(0);
    expect(of(fresh, start + 3 * hour).ready).toBe(1);
    expect(of(fresh, start + 24 * hour).ready).toBe(8);
    expect(of(fresh, start + hour).next).toBe(2 * hour);
  });

  it("stop coming when the building is full", () => {
    const later = of(fresh, start + 30 * 24 * hour);
    expect(later).toMatchObject({ ready: 24, most: 24, next: null });
  });

  it("do not come to a building of a level too low", () => {
    expect(of(fresh, start + 99 * hour, "kharakternyk")).toMatchObject({ ready: 0, perWeek: 0, next: null });
  });

  it("keep the one on the way when the ready ones are taken", () => {
    const now = start + 7 * hour;
    const { state, taken } = takeFromDwelling(kurin, fresh, now);
    expect(taken).toEqual({ kozak: 2 });
    expect(of(state, now).ready).toBe(0);
    expect(of(state, now).next).toBe(2 * hour);
    expect(of(state, start + 9 * hour).ready).toBe(1);
  });

  it("do not save up time over the brim", () => {
    const now = start + 30 * 24 * hour;
    const { state, taken } = takeFromDwelling(kurin, fresh, now);
    expect(taken.kozak).toBe(24);
    expect(of(state, now + 3 * hour).ready).toBe(1);
  });

  it("wait at the door of a house that has just been built, a day of them", () => {
    const built = newDwelling(kurin, start);
    expect(of(built, start)).toMatchObject({ ready: 8, perWeek: 56 });
    expect(of(built, start, "kharakternyk").ready).toBe(0);
    const { taken } = takeFromDwelling(kurin, built, start);
    expect(taken).toEqual({ kozak: 8 });
  });

  it("have one at the door even when only a few come in a week", () => {
    const few = { ...kurin, fighters: [{ troop: "gryphon", share: [30, 30], perWeek: [2, 3] }] };
    const built = newDwelling(few, start);
    expect(dwellingStock(few, built, start)).toEqual([{ troop: "gryphon", perWeek: 2, ready: 1, most: 1, next: null }]);
  });

  it("get their very first house for nothing, whichever it is, but not one that needs a card", () => {
    expect(dwellingCost(kurin, 0, true)).toEqual({});
    expect(dwellingCost(kurin, 0, false)).toEqual({ gold: 1000 });
    expect(dwellingCost(kurin, 1, true)).toEqual({ gold: 2500 });
    expect(dwellingCost(kurin, 2, false)).toBeNull();
    expect(dwellingCost({ ...kurin, needsCard: true }, 0, true)).toEqual({ gold: 1000 });
  });

  it("are all kept when the building is raised, and those who could not come before are there at once", () => {
    const now = start + 10 * hour;
    const raised = raiseDwelling(kurin, fresh, now);
    expect(raised.level).toBe(2);
    expect(of(raised, now).ready).toBe(of(fresh, now).ready);
    expect(of(raised, now, "kharakternyk").ready).toBe(2);
    expect(of(raised, now + 12 * hour, "kharakternyk").ready).toBe(3);
    expect(raiseDwelling(kurin, raised, now)).toBe(raised);
  });

  it("ignore a clock that runs backwards", () => {
    expect(of(fresh, start - 5 * hour).ready).toBe(0);
  });
});
