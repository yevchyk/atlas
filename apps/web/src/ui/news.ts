import type { Balances } from "@atlas/shared";
import type { ReactNode } from "react";

/** Something good has happened by itself. It is said under the purse and never takes the screen from the player. */
export interface News {
  /** What has a name is told once, however often a page asks. */
  id?: string;
  sign: ReactNode;
  say: string;
  /** A few words more. */
  about?: string | undefined;
  gains?: Partial<Balances> | undefined;
  /** There is more to look at: a touch of the strip opens it. */
  open?: () => void;
  /** It is about what the player sees this very moment: whatever is being said waits. */
  now?: boolean;
}

let queue: readonly News[] = [];
/** Milliseconds the strip has been before the player's eyes: another page does not begin the count anew. */
let seen = 0;
const told = new Set<string>();
const listeners = new Set<() => void>();
const change = (next: readonly News[]) => {
  if (next[0] !== queue[0]) seen = 0;
  queue = next;
  for (const listener of listeners) listener();
};

export function tell(news: News): void {
  if (news.id !== undefined) {
    if (told.has(news.id)) return;
    told.add(news.id);
  }
  change(news.now ? [news, ...queue] : [...queue, news]);
}

/** What is being said now, and the way on to the next one. */
export const now = (): News | null => queue[0] ?? null;
export const next = (): void => change(queue.slice(1));
/** The strip has been seen for so much longer; says how long in all. */
export const look = (ms = 0): number => {
  seen += ms;
  return seen;
};
/** A strip noticed on the page the player leaves does not follow them, nor does one that opens something there. */
const NOTICED_MS = 1_000;
export const leave = (): void => {
  const rest = queue.filter((n, i) => !n.open && (i > 0 || seen < NOTICED_MS));
  if (rest.length < queue.length) change(rest);
};
export const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
