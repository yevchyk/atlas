import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getMode,
  getPosition,
  type PositionMode,
  reportGps,
  simulateAt,
  simulateRoute,
  stopRoute,
  subscribeMode,
  subscribePosition,
  switchToGps,
} from "./store";

const KYIV = { lat: 50.45, lng: 30.52 };
/** About 111 m north of KYIV. */
const NORTH = { lat: 50.451, lng: 30.52 };

beforeEach(() => {
  vi.useFakeTimers();
  switchToGps();
});

afterEach(() => {
  stopRoute();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("GPS fixes", () => {
  it("move the player and reach subscribers until they unsubscribe", () => {
    const seen = vi.fn();
    const unsubscribe = subscribePosition(seen);
    expect(reportGps({ ...KYIV, accuracy: 12, at: 1 })).toBe(true);
    expect(getPosition()).toEqual({ ...KYIV, accuracy: 12, at: 1, source: "gps" });
    expect(seen).toHaveBeenCalledExactlyOnceWith(getPosition());

    unsubscribe();
    reportGps({ ...NORTH, at: 2 });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("are ignored while the simulator drives, and accepted again after switching back", () => {
    simulateAt(KYIV);
    expect(reportGps({ ...NORTH, at: 1 })).toBe(false);
    expect(getPosition()).toMatchObject({ ...KYIV, source: "simulator" });

    switchToGps();
    expect(reportGps({ ...NORTH, at: 2 })).toBe(true);
    expect(getPosition()).toMatchObject({ ...NORTH, source: "gps" });
  });
});

describe("position mode", () => {
  it("notifies only when it really changes", () => {
    const modes: PositionMode[] = [];
    const unsubscribe = subscribeMode((mode) => modes.push(mode));
    simulateAt(KYIV);
    simulateAt(NORTH);
    switchToGps();
    switchToGps();
    unsubscribe();
    simulateAt(KYIV);
    expect(modes).toEqual(["simulator", "gps"]);
  });
});

describe("simulated route", () => {
  it("walks at the given speed and time scale, then stops ticking", () => {
    const onProgress = vi.fn();
    // 1.5 m/s, 20 times faster: 30 m per real second, so ~111 m take 4 ticks.
    simulateRoute([KYIV, NORTH], 1.5, 20, { onProgress });
    expect(getPosition()).toMatchObject(KYIV);

    vi.advanceTimersByTime(1000);
    const [traveled, total, done] = onProgress.mock.lastCall ?? [];
    expect(traveled).toBeCloseTo(30);
    expect(total).toBeGreaterThan(110);
    expect(done).toBe(false);

    vi.advanceTimersByTime(3000);
    expect(onProgress.mock.lastCall?.[2]).toBe(true);
    expect(getPosition()?.lat).toBeCloseTo(NORTH.lat);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is cancelled by a jump, by a new route and by going back to GPS", () => {
    const first = vi.fn();
    simulateRoute([KYIV, NORTH], 1, 1, { onProgress: first });
    simulateRoute([NORTH, KYIV], 1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(first).toHaveBeenCalledTimes(1);

    simulateAt(KYIV);
    expect(vi.getTimerCount()).toBe(0);

    simulateRoute([KYIV, NORTH], 1);
    switchToGps();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("in production", () => {
  it("refuses the simulator and leaves the player where the GPS put them", () => {
    reportGps({ ...KYIV, at: 1 });
    vi.stubEnv("DEV", false);
    expect(() => simulateAt(NORTH)).toThrow("dev-only");
    expect(() => simulateRoute([KYIV, NORTH], 1)).toThrow("dev-only");
    expect(getMode()).toBe("gps");
    expect(getPosition()).toEqual({ ...KYIV, at: 1, source: "gps" });
    expect(vi.getTimerCount()).toBe(0);
  });
});
