import { afterEach, describe, expect, it, vi } from "vitest";
import { devClockOffsetMs, gameNow, setDevClockOffset } from "./clock";

const HOUR = 3_600_000;

describe("game clock", () => {
  afterEach(() => {
    setDevClockOffset(0);
    vi.useRealTimers();
  });

  it("is the wall clock while nobody moved it", () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z") });
    expect(devClockOffsetMs()).toBe(0);
    expect(gameNow()).toBe(Date.parse("2026-12-28T10:00:00Z"));
  });

  it("runs ahead of the wall clock by the dev offset and keeps ticking with it", () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z") });
    setDevClockOffset(5 * HOUR);
    expect(devClockOffsetMs()).toBe(5 * HOUR);
    expect(gameNow()).toBe(Date.parse("2026-12-28T15:00:00Z"));

    vi.advanceTimersByTime(90_000);
    expect(gameNow()).toBe(Date.parse("2026-12-28T15:01:30Z"));
  });

  it("never runs behind real time: a negative offset becomes zero", () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z") });
    setDevClockOffset(-2 * HOUR);
    expect(devClockOffsetMs()).toBe(0);
    expect(gameNow()).toBe(Date.now());
  });

  it("keeps whole milliseconds", () => {
    setDevClockOffset(1234.9);
    expect(devClockOffsetMs()).toBe(1234);
    setDevClockOffset(-0.5);
    expect(devClockOffsetMs()).toBe(0);
  });

  it("can be moved back to real time", () => {
    setDevClockOffset(24 * HOUR);
    setDevClockOffset(0);
    expect(devClockOffsetMs()).toBe(0);
  });
});
