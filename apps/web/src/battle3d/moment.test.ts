import { describe, expect, it } from "vitest";
import type { Chance } from "./chance";
import { REST_MS, type Slot, turnSlot, WAIT_MS } from "./moment";

const chance = (key: string, text = key): Chance => ({
  key,
  text,
  order: { type: "attack", squads: ["a"], target: "b" },
  at: { x: 0, y: 0 },
});
const empty: Slot = { chance: null, came: 0, rests: 1_000 };

describe("the slot for a good moment", () => {
  it("rests before the first one and shows the best", () => {
    expect(turnSlot(empty, () => [chance("fire")], 900)).toBe(empty);
    expect(turnSlot(empty, () => [chance("fire"), chance("ride")], 1_000).chance?.key).toBe("fire");
    expect(turnSlot(empty, () => [], 1_000)).toBe(empty);
  });

  it("keeps the same one under the finger, even when a better one has come", () => {
    const shown = turnSlot(empty, () => [chance("fire")], 1_000);
    const next = turnSlot(shown, () => [chance("ride"), chance("fire", "more")], 3_000);
    expect(next.chance).toMatchObject({ key: "fire", text: "more" });
  });

  it("lets it go when it is worth nothing or its time is up, then rests", () => {
    const shown = turnSlot(empty, () => [chance("fire")], 1_000);
    expect(turnSlot(shown, () => [chance("ride")], 2_000)).toMatchObject({ chance: null, rests: 2_000 + REST_MS });
    expect(turnSlot(shown, () => [chance("fire")], 1_000 + WAIT_MS).chance).toBeNull();
  });
});
