import { cellOf, type LocationAccepted } from "@atlas/shared";
import { useSyncExternalStore } from "react";
import { ApiError, api } from "../api";
import { refreshGps, startGps } from "./gps";
import { type ReportedFix, shouldReport } from "./gps-status";
import { getMode, getPosition, type PlayerPosition, setPosition, subscribePosition } from "./store";

/**
 * Tells the server where the player is, on every screen of the game. The server acts only on a position a few
 * minutes old, so somebody who stands still or looks at their castle must be heard from too.
 */
export interface Reports {
  /** How many reports the server has taken. */
  count: number;
  /** Why the last one was refused, in words for the player. */
  refused: string | null;
}

/** Older than this, the position is asked for again: a watch says nothing while nobody moves. */
const STALE_MS = 120_000;
const LOOK_MS = 15_000;

let state: Reports = { count: 0, refused: null };
let last: ReportedFix | null = null;
let running: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(next: Reports): void {
  state = next;
  for (const listener of listeners) listener();
}

async function report(position: PlayerPosition, now = false): Promise<void> {
  const fix = { lat: position.lat, lng: position.lng, at: Date.now() };
  if (!now && !shouldReport(last, fix)) return;
  last = fix;
  try {
    await api<LocationAccepted>("/location", {
      method: "POST",
      body: { lat: position.lat, lng: position.lng, accuracy: position.accuracy, source: position.source },
    });
    set({ count: state.count + 1, refused: null });
  } catch (error) {
    // Not fatal; the next fix tries again.
    if (last === fix) last = null;
    if (error instanceof ApiError && error.code === "impossible_movement") set({ ...state, refused: error.message });
    else console.warn("location report failed", error);
  }
}

/**
 * Before something that is done on the spot: the server must know the cell the player has just walked into. Reports
 * are sparse, and a button that says «come closer» to somebody who has come is a lie.
 */
export async function tellWhere(): Promise<void> {
  const position = getPosition();
  if (position && (!last || cellOf(last) !== cellOf(position))) await report(position, true);
}

/** Asks for a fresh position when the last report has grown old and somebody looks at the game. */
function look(): void {
  if (document.visibilityState !== "visible") return;
  if (last && Date.now() - last.at < STALE_MS) return;
  const position = getPosition();
  if (getMode() === "simulator") {
    if (position) setPosition({ ...position, at: Date.now() });
  } else if (position) refreshGps();
}

/** Starts the watch and the reports; returns the way to stop them. One is enough for the whole game. */
export function startReports(): () => void {
  if (running) return running;
  startGps();
  const first = getPosition();
  if (first) void report(first);
  const quiet = subscribePosition((position) => position && void report(position));
  const timer = setInterval(look, LOOK_MS);
  document.addEventListener("visibilitychange", look);
  running = () => {
    quiet();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
    running = null;
    last = null;
    set({ count: 0, refused: null });
  };
  return running;
}

export function useReports(): Reports {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
