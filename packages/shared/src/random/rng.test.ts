import { describe, expect, it } from "vitest";
import { createRng, pickWeighted } from "./rng";

describe("pickWeighted", () => {
  it("never picks zero weights and follows proportions", () => {
    const rng = createRng(42);
    const counts = [0, 0, 0];
    for (let i = 0; i < 10_000; i++) {
      const picked = pickWeighted(rng, [3, 0, 1]);
      counts[picked] = (counts[picked] ?? 0) + 1;
    }
    expect(counts[1]).toBe(0);
    const share = (counts[0] ?? 0) / ((counts[0] ?? 0) + (counts[2] ?? 0));
    expect(share).toBeGreaterThan(0.7);
    expect(share).toBeLessThan(0.8);
  });

  it("is deterministic for a seed", () => {
    const a = createRng(7);
    const b = createRng(7);
    const picks = (rng: ReturnType<typeof createRng>) => Array.from({ length: 20 }, () => pickWeighted(rng, [1, 2, 3]));
    expect(picks(a)).toEqual(picks(b));
  });

  it("rejects all-zero weights", () => {
    expect(() => pickWeighted(createRng(1), [0, 0])).toThrow(RangeError);
  });
});

describe("rng state", () => {
  it("resumes the same sequence from a saved state", () => {
    const original = createRng(99);
    for (let i = 0; i < 17; i++) original.next();
    const resumed = createRng(original.state());
    expect(Array.from({ length: 10 }, () => resumed.next())).toEqual(Array.from({ length: 10 }, () => original.next()));
  });
});
