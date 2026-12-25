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
}

let queue: readonly News[] = [];
const told = new Set<string>();
const listeners = new Set<() => void>();
const change = (next: readonly News[]) => {
  queue = next;
  for (const listener of listeners) listener();
};

export function tell(news: News): void {
  if (news.id !== undefined) {
    if (told.has(news.id)) return;
    told.add(news.id);
  }
  change([...queue, news]);
}

/** What is being said now, and the way on to the next one. */
export const now = (): News | null => queue[0] ?? null;
export const next = (): void => change(queue.slice(1));
export const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
