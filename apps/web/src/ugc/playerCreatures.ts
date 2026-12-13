import type { Creature } from "@atlas/shared";
import { useSyncExternalStore } from "react";
import { api } from "../api";

export interface WinnerTitle {
  seasonName: string;
  place: number;
  printRun: number;
  printed: number;
}

export type PlayerCreature = Creature & {
  status: "active" | "hidden" | "removed";
  /** Season winner: a frame and a badge, never stats. */
  winner?: WinnerTitle | null;
};

/**
 * Approved player creatures from the server. Content creatures ship with the web app; these arrive at
 * run time, so names and art lookups check here too. A card can be approved while the page is open, so
 * the list is fetched again on every screen change and when the tab comes back (at most once in
 * `MIN_INTERVAL_MS`), and screens that read it re-render when it changes.
 */
const byId = new Map<string, PlayerCreature>();
const listeners = new Set<() => void>();
let version = 0;
let loading: Promise<void> | null = null;
let loadedAt = 0;

export const MIN_INTERVAL_MS = 15_000;

function replace(creatures: PlayerCreature[]): void {
  byId.clear();
  for (const creature of creatures) byId.set(creature.id, creature);
  version += 1;
  for (const listener of listeners) listener();
}

/** Fetches the list unless it was fetched a moment ago; `force` skips that wait. */
export function loadPlayerCreatures(force = false): Promise<void> {
  if (loading) return loading;
  if (!force && loadedAt > 0 && Date.now() - loadedAt < MIN_INTERVAL_MS) return Promise.resolve();
  loading = api<{ creatures: PlayerCreature[] }>("/creatures/player")
    .then(({ creatures }) => {
      loadedAt = Date.now();
      replace(creatures);
    })
    .catch(() => undefined) // keep what we had; the next screen change tries again
    .finally(() => {
      loading = null;
    });
  return loading;
}

export const playerCreature = (id: string): PlayerCreature | undefined => byId.get(id);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the calling component whenever the player creature list changes. */
export const usePlayerCreaturesVersion = (): number => useSyncExternalStore(subscribe, () => version);

/** Tests and the Lab: put creatures in without a server. */
export function setPlayerCreatures(creatures: PlayerCreature[]): void {
  replace(creatures);
}
