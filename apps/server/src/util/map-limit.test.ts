import { describe, expect, it } from "vitest";
import { mapLimit } from "./map-limit";

const tick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("mapLimit", () => {
  it("keeps the input order even when later items finish first", async () => {
    const result = await mapLimit([20, 10, 1], 3, async (ms, index) => {
      await tick(ms);
      return `${index}:${ms}`;
    });
    expect(result).toEqual(["0:20", "1:10", "2:1"]);
  });

  it("never runs more than `limit` at once, and does use the whole limit", async () => {
    let running = 0;
    let peak = 0;
    await mapLimit(Array.from({ length: 20 }), 4, async () => {
      running += 1;
      peak = Math.max(peak, running);
      await tick(1);
      running -= 1;
    });
    expect(peak).toBe(4);
  });

  it("calls fn exactly once per item", async () => {
    const seen: number[] = [];
    await mapLimit([1, 2, 3, 4, 5], 2, async (n) => {
      await tick(1);
      seen.push(n);
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("returns nothing for no items, and treats a limit below 1 as 1", async () => {
    expect(await mapLimit([], 4, async () => 1)).toEqual([]);
    expect(await mapLimit([1, 2], 0, async (n) => n * 2)).toEqual([2, 4]);
  });

  it("rejects when one call fails", async () => {
    await expect(
      mapLimit([1, 2, 3], 2, async (n) => {
        if (n === 2) throw new Error("boom");
        return n;
      }),
    ).rejects.toThrow("boom");
  });
});
