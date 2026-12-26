import type { NightPlan } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { worried } from "./Horde";

const strikes = Date.parse("2026-12-26T01:00:00Z");
const hours = (n: number) => strikes - n * 3_600_000;
const plan = (held: number) =>
  ({ strikesAt: new Date(strikes).toISOString(), odds: { held, tries: 5 } }) as unknown as NightPlan;

describe("the sign of tonight's horde", () => {
  it("hangs all day over a castle that will not hold alone", () => {
    expect(worried(plan(0), hours(20))).toBe(true);
    expect(worried(plan(3), hours(20))).toBe(true);
  });

  it("comes out only in the evening when the walls are strong", () => {
    expect(worried(plan(5), hours(20))).toBe(false);
    // Whoever plays after work hears of the night while there is time to get ready.
    expect(worried(plan(5), hours(9))).toBe(true);
  });

  it("goes away once the horde has come", () => {
    expect(worried(plan(0), strikes + 1)).toBe(false);
  });
});
