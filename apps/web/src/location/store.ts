import { type LatLng, type LocationSource, positionAlongRoute } from "@atlas/shared";

/**
 * Where the game thinks the player is. Fed by the browser GPS in normal play,
 * or by the dev-only simulator (Lab → «Симулятор локації»).
 */
export interface PlayerPosition extends LatLng {
  source: LocationSource;
  accuracy?: number;
  at: number;
}

type Listener = (position: PlayerPosition | null) => void;

/** Who drives the player: the real GPS, or (dev only) the simulator. GPS fixes are ignored in simulator mode. */
export type PositionMode = "gps" | "simulator";

let current: PlayerPosition | null = null;
let mode: PositionMode = "gps";
const listeners = new Set<Listener>();
const modeListeners = new Set<(mode: PositionMode) => void>();

export function getMode(): PositionMode {
  return mode;
}

export function subscribeMode(listener: (mode: PositionMode) => void): () => void {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

function setMode(next: PositionMode): void {
  if (mode === next) return;
  mode = next;
  for (const listener of modeListeners) listener(mode);
}

/** A fix from the browser GPS. Returns false when ignored because the simulator is in control. */
export function reportGps(fix: LatLng & { accuracy?: number; at: number }): boolean {
  if (mode === "simulator") return false;
  setPosition({ ...fix, source: "gps" });
  return true;
}

/** Dev-only: hands control back from the simulator to the real GPS. */
export function switchToGps(): void {
  stopRoute();
  setMode("gps");
}

export function getPosition(): PlayerPosition | null {
  return current;
}

export function subscribePosition(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPosition(position: PlayerPosition): void {
  current = position;
  for (const listener of listeners) listener(current);
}

/** Dev-only: puts the player at a point. */
export function simulateAt(point: LatLng): void {
  if (!import.meta.env.DEV) throw new Error("location simulator is dev-only");
  stopRoute();
  setMode("simulator");
  setPosition({ ...point, source: "simulator", at: Date.now() });
}

let routeTimer: ReturnType<typeof setInterval> | undefined;

export interface RouteRun {
  /** Meters covered and total, updated on every tick. */
  onProgress?: (traveled: number, total: number, done: boolean) => void;
}

/**
 * Dev-only: moves the player along a route at `speedMps`, `timeScale` times faster than real time.
 * Ticks once a second (real time).
 */
export function simulateRoute(route: LatLng[], speedMps: number, timeScale = 1, run: RouteRun = {}): void {
  if (!import.meta.env.DEV) throw new Error("location simulator is dev-only");
  stopRoute();
  setMode("simulator");
  const startedAt = Date.now();
  const tick = () => {
    const elapsed = ((Date.now() - startedAt) / 1000) * timeScale;
    const progress = positionAlongRoute(route, speedMps, elapsed);
    setPosition({ ...progress.position, source: "simulator", at: Date.now() });
    run.onProgress?.(progress.traveled, progress.total, progress.done);
    if (progress.done) stopRoute();
  };
  tick();
  routeTimer = setInterval(tick, 1000);
}

export function stopRoute(): void {
  if (routeTimer !== undefined) clearInterval(routeTimer);
  routeTimer = undefined;
}
