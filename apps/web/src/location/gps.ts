import { type GpsStatus, statusFromErrorCode } from "./gps-status";
import { reportGps } from "./store";

type Listener = (status: GpsStatus) => void;

let status: GpsStatus = { kind: "idle" };
let watchId: number | undefined;
const listeners = new Set<Listener>();

function setStatus(next: GpsStatus): void {
  status = next;
  for (const listener of listeners) listener(status);
}

export function getGpsStatus(): GpsStatus {
  return status;
}

export function subscribeGpsStatus(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function take(position: GeolocationPosition): void {
  const { latitude, longitude, accuracy } = position.coords;
  reportGps({ lat: latitude, lng: longitude, accuracy, at: position.timestamp });
  setStatus({ kind: "active", accuracy });
}

/**
 * Asks for the position once more: a watch is silent while the player stands still. Indoors a phone may find no
 * new fix at all; `onSilence` is told then, and what the watch has said stays true.
 */
export function refreshGps(onSilence: () => void = () => undefined): void {
  if (watchId === undefined) return;
  navigator.geolocation.getCurrentPosition(take, onSilence, {
    enableHighAccuracy: true,
    maximumAge: 30_000,
    timeout: 10_000,
  });
}

/**
 * Starts watching the browser position. Safe to call many times: one watch at most.
 * Positions go to the location store, which ignores them while the dev simulator drives the player.
 */
export function startGps(): void {
  if (watchId !== undefined) return;
  if (typeof window !== "undefined" && !window.isSecureContext) {
    setStatus({ kind: "insecure" });
    return;
  }
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    setStatus({ kind: "unsupported" });
    return;
  }
  setStatus({ kind: "waiting" });
  watchId = navigator.geolocation.watchPosition(
    take,
    (error) => {
      const next = statusFromErrorCode(error.code);
      // A denied permission ends the watch; clear it so «try again» starts a fresh one.
      if (next.kind === "denied") stopGps(next);
      else setStatus(next);
    },
    { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
  );
}

export function stopGps(finalStatus: GpsStatus = { kind: "idle" }): void {
  if (watchId !== undefined && typeof navigator !== "undefined") navigator.geolocation.clearWatch(watchId);
  watchId = undefined;
  setStatus(finalStatus);
}

export function restartGps(): void {
  stopGps();
  startGps();
}
