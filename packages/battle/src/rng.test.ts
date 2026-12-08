import { describe, expect, it } from "vitest";
import { createRng, seedFromString } from "./rng";

describe("createRng", () => {
  it("produces the same sequence for the same seed", () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it("produces different sequences for different seeds", () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it("keeps int() within inclusive bounds", () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const value = rng.int(3, 6);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(6);
    }
  });

  it("rejects an empty range", () => {
    expect(() => createRng(1).int(5, 4)).toThrow(RangeError);
  });
});

describe("seedFromString", () => {
  it("is stable for the same input", () => {
    expect(seedFromString("battle-123")).toBe(seedFromString("battle-123"));
  });
});
