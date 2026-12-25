import { describe, expect, it } from "vitest";
import { isTime } from "./KeepOffer";

const DAY = 24 * 60 * 60 * 1000;

describe("the offer to keep a game", () => {
  it("comes once in three days", () => {
    expect(isTime(null, 10 * DAY)).toBe(true);
    expect(isTime(String(9 * DAY), 10 * DAY)).toBe(false);
    expect(isTime(String(6 * DAY), 10 * DAY)).toBe(true);
    expect(isTime("nonsense", 10 * DAY)).toBe(true);
  });
});
