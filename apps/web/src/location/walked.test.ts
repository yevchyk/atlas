import { offsetMeters } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { type Anchor, add, step } from "./walked";

const start: Anchor = { lat: 50.6199, lng: 26.2516, at: 0 };
const after = (metres: number, seconds: number, accuracy = 10) => ({
  ...offsetMeters(start, metres, 0),
  at: seconds * 1000,
  accuracy,
});

describe("how far a player has walked", () => {
  it("counts a walk", () => {
    expect(step(start, after(40, 30)).metres).toBeCloseTo(40, 0);
  });

  it("does not count the wandering of a phone that lies still", () => {
    const { metres, anchor } = step(start, after(9, 30));
    expect(metres).toBe(0);
    // Small steps add up: they are counted from the old point, not from the last fix.
    expect(anchor).toEqual(start);
    expect(step(anchor, after(27, 60)).metres).toBeCloseTo(27, 0);
  });

  it("does not count a ride, and goes on from where it ended", () => {
    const ride = step(start, after(500, 30));
    expect(ride.metres).toBe(0);
    expect(ride.anchor.at).toBe(30_000);
  });

  it("does not believe a bad fix", () => {
    expect(step(start, after(80, 60, 200))).toEqual({ metres: 0, anchor: start });
  });

  it("keeps a week by days and the whole sum", () => {
    let walked = { total: 0, days: {} as Record<string, number> };
    for (let day = 1; day <= 9; day++) walked = add(walked, 100, `2026-12-0${day}`);
    expect(walked.total).toBe(900);
    expect(Object.keys(walked.days)).toHaveLength(7);
    expect(walked.days["2026-12-02"]).toBeUndefined();
  });
});
