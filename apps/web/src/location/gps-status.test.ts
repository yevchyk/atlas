import { offsetMeters } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { defaultReportPolicy, isBlocking, shouldReport, statusFromErrorCode } from "./gps-status";

const kyiv = { lat: 50.4501, lng: 30.5234 };

describe("statusFromErrorCode", () => {
  it("maps the W3C error codes", () => {
    expect(statusFromErrorCode(1)).toEqual({ kind: "denied" });
    expect(statusFromErrorCode(2)).toEqual({ kind: "unavailable" });
    expect(statusFromErrorCode(3)).toEqual({ kind: "timeout" });
    expect(statusFromErrorCode(99)).toEqual({ kind: "unavailable" });
  });
});

describe("isBlocking", () => {
  it("blocks only on states the player must fix", () => {
    expect(isBlocking({ kind: "denied" })).toBe(true);
    expect(isBlocking({ kind: "unsupported" })).toBe(true);
    expect(isBlocking({ kind: "insecure" })).toBe(true);
    expect(isBlocking({ kind: "timeout" })).toBe(false);
    expect(isBlocking({ kind: "waiting" })).toBe(false);
    expect(isBlocking({ kind: "active", accuracy: 10 })).toBe(false);
  });
});

describe("shouldReport", () => {
  const start = { ...kyiv, at: 1_000_000 };

  it("always reports the first fix", () => {
    expect(shouldReport(null, start)).toBe(true);
  });

  it("does not report more often than the minimum interval, even when moving fast", () => {
    const far = { ...offsetMeters(kyiv, 500, 90), at: start.at + defaultReportPolicy.minIntervalMs - 1 };
    expect(shouldReport(start, far)).toBe(false);
  });

  it("reports after the interval only when the player moved enough", () => {
    const at = start.at + defaultReportPolicy.minIntervalMs;
    expect(shouldReport(start, { ...offsetMeters(kyiv, 10, 0), at })).toBe(false);
    expect(shouldReport(start, { ...offsetMeters(kyiv, 30, 0), at })).toBe(true);
  });

  it("sends a heartbeat when standing still for long", () => {
    const at = start.at + defaultReportPolicy.heartbeatMs;
    expect(shouldReport(start, { ...kyiv, at })).toBe(true);
  });
});
