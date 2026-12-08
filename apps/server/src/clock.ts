/**
 * Game time. In production it is the wall clock. In dev mode the Lab can move it forward
 * («перемотка часу») to watch lazy values such as outpost storage grow without waiting.
 * Only time-based game values read this; sessions, location freshness and logs use real time.
 */
let offsetMs = 0;

export function gameNow(): number {
  return Date.now() + offsetMs;
}

export function devClockOffsetMs(): number {
  return offsetMs;
}

/** Dev only (the route checks dev mode). Never moves backwards past real time. */
export function setDevClockOffset(ms: number): void {
  offsetMs = Math.max(0, Math.trunc(ms));
}
