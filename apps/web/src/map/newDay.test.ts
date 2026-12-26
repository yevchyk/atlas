import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDay } from "./newDay";

describe("a new day on the map", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const evening = Date.parse("2026-12-26T18:00:00Z");
  const morning = Date.parse("2026-12-27T07:00:00Z");

  it("is no news on the first one", () => {
    expect(newDay(evening)).toBe(false);
    expect(newDay(evening + 60_000)).toBe(false);
  });

  it("is told once on the next", () => {
    newDay(evening);
    expect(newDay(morning)).toBe(true);
    expect(newDay(morning + 60_000)).toBe(false);
  });
});
