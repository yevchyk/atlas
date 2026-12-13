import type { Creature } from "@atlas/shared";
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
 * run time, so names and art lookups check here too. Loaded once per page.
 */
const byId = new Map<string, PlayerCreature>();
let loading: Promise<void> | null = null;

export function loadPlayerCreatures(): Promise<void> {
  loading ??= api<{ creatures: PlayerCreature[] }>("/creatures/player")
    .then(({ creatures }) => {
      for (const creature of creatures) byId.set(creature.id, creature);
    })
    .catch(() => {
      loading = null; // try again next time
    });
  return loading;
}

export const playerCreature = (id: string): PlayerCreature | undefined => byId.get(id);

/** Tests and the Lab: put creatures in without a server. */
export function setPlayerCreatures(creatures: PlayerCreature[]): void {
  byId.clear();
  for (const creature of creatures) byId.set(creature.id, creature);
}
