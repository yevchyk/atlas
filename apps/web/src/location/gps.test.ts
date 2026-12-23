import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGpsStatus, restartGps, startGps, stopGps, subscribeGpsStatus } from "./gps";
import { getPosition, switchToGps } from "./store";

const watchPosition = vi.fn<(ok: PositionCallback, fail: PositionErrorCallback) => number>();
const clearWatch = vi.fn();

function lastWatch() {
  const call = watchPosition.mock.lastCall;
  if (!call) throw new Error("expected a GPS watch");
  return {
    fix: (latitude: number, longitude: number) =>
      call[0]({ coords: { latitude, longitude, accuracy: 8 }, timestamp: 42 } as GeolocationPosition),
    fail: (code: number) => call[1]({ code } as GeolocationPositionError),
  };
}

beforeEach(() => {
  let id = 0;
  watchPosition.mockReset().mockImplementation(() => id++);
  clearWatch.mockReset();
  vi.stubGlobal("window", { isSecureContext: true });
  vi.stubGlobal("navigator", { geolocation: { watchPosition, clearWatch } });
  switchToGps();
});

afterEach(() => {
  stopGps();
  vi.unstubAllGlobals();
});

describe("browser GPS", () => {
  it("opens one watch however many times it is started", () => {
    startGps();
    startGps();
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(getGpsStatus()).toEqual({ kind: "waiting" });
  });

  it("sends fixes to the location store and reports the accuracy", () => {
    const seen = vi.fn();
    const unsubscribe = subscribeGpsStatus(seen);
    startGps();
    lastWatch().fix(50.45, 30.52);
    expect(getPosition()).toEqual({ lat: 50.45, lng: 30.52, accuracy: 8, at: 42, source: "gps" });
    expect(seen.mock.calls.map(([status]) => status)).toEqual([{ kind: "waiting" }, { kind: "active", accuracy: 8 }]);

    unsubscribe();
    stopGps();
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("ends the watch when permission is denied, so trying again opens a fresh one", () => {
    startGps();
    lastWatch().fail(1);
    expect(getGpsStatus().kind).toBe("denied");
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);

    startGps();
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  it("keeps the watch after a temporary error and recovers with the next fix", () => {
    startGps();
    lastWatch().fail(3);
    expect(getGpsStatus().kind).not.toBe("denied");
    expect(clearWatch).not.toHaveBeenCalled();
    lastWatch().fix(50.45, 30.52);
    expect(getGpsStatus().kind).toBe("active");
  });

  it("replaces the old watch on restart", () => {
    startGps();
    restartGps();
    expect(clearWatch).toHaveBeenCalledExactlyOnceWith(0);
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  it("explains why it cannot start on plain http or without geolocation", () => {
    vi.stubGlobal("window", { isSecureContext: false });
    startGps();
    expect(getGpsStatus()).toEqual({ kind: "insecure" });

    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", {});
    startGps();
    expect(getGpsStatus()).toEqual({ kind: "unsupported" });
    expect(watchPosition).not.toHaveBeenCalled();
  });
});
