import { describe, expect, it } from "vitest";
import { RateLimit } from "./rate-limit";

describe("RateLimit", () => {
  it("stops after so many attempts and starts over with the next window", () => {
    const limit = new RateLimit(3, 60_000);
    expect([0, 1, 2].map((s) => limit.hit("a", s * 1000))).toEqual([null, null, null]);
    expect(limit.hit("a", 10_000)).toBe(50);
    expect(limit.hit("b", 10_000)).toBeNull();
    expect(limit.hit("a", 60_000)).toBeNull();
  });

  it("forgets bad attempts after a good one", () => {
    const limit = new RateLimit(1, 60_000);
    limit.hit("a", 0);
    limit.forget("a");
    expect(limit.hit("a", 1)).toBeNull();
  });
});
