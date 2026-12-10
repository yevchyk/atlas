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

let current: PlayerPosition | null = null;
const listeners = new Set<Listener>();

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
