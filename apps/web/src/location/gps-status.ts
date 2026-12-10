import { distanceMeters, type LatLng } from "@atlas/shared";

/**
 * What the browser's geolocation is doing. Pure data, so the screens for each state
 * can be shown in the Lab and tested without a real GPS.
 */
export type GpsStatus =
  | { kind: "idle" }
  | { kind: "unsupported" }
  | { kind: "insecure" }
  | { kind: "waiting" }
  | { kind: "active"; accuracy: number }
  | { kind: "denied" }
  | { kind: "unavailable" }
  | { kind: "timeout" };

export type GpsStatusKind = GpsStatus["kind"];

/** GeolocationPositionError codes from the W3C spec. */
export const geolocationErrorCodes = { permissionDenied: 1, positionUnavailable: 2, timeout: 3 } as const;

export function statusFromErrorCode(code: number): GpsStatus {
  switch (code) {
    case geolocationErrorCodes.permissionDenied:
      return { kind: "denied" };
    case geolocationErrorCodes.timeout:
      return { kind: "timeout" };
    default:
      return { kind: "unavailable" };
  }
}

/** True when the player cannot play until they change something (permission, browser, address). */
export function isBlocking(status: GpsStatus): boolean {
  return status.kind === "denied" || status.kind === "unsupported" || status.kind === "insecure";
}

export interface ReportedFix extends LatLng {
  at: number;
}

export interface ReportPolicy {
  /** Never report more often than this. */
  minIntervalMs: number;
  /** Movement needed before the next report... */
  minMeters: number;
  /** ...unless this much time passed: a heartbeat so the server knows the player is still there. */
  heartbeatMs: number;
}

export const defaultReportPolicy: ReportPolicy = { minIntervalMs: 15_000, minMeters: 25, heartbeatMs: 120_000 };

/**
 * Whether a new position is worth sending to the server. Keeps traffic low and, together with the
 * server storing only the current cell, means no movement track is ever built from these reports.
 */
export function shouldReport(
  last: ReportedFix | null,
  next: ReportedFix,
  policy: ReportPolicy = defaultReportPolicy,
): boolean {
  if (!last) return true;
  const elapsed = next.at - last.at;
  if (elapsed < policy.minIntervalMs) return false;
  if (elapsed >= policy.heartbeatMs) return true;
  return distanceMeters(last, next) >= policy.minMeters;
}
