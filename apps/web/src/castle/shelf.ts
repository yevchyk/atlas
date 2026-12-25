import { type DecorRules, type DecorView, decorRulesSchema, isEarned } from "@atlas/shared";
import json from "../../../../content/castle/decor.json";

/** Things of the green: what they are called, what they remember and what earns them. */
export const decorRules: DecorRules = decorRulesSchema.parse(json);
export const thingOf = (id: string) => decorRules.things.find((t) => t.id === id);

const earned = (view: DecorView, id: string): boolean => {
  const p = view.things[id];
  return p !== undefined && isEarned(p);
};

/** On the shelf: first what can be put now, then what is the closest to be earned. */
export function shelf(view: DecorView): string[] {
  const near = (id: string) => {
    const p = view.things[id];
    return p ? p.have / p.of : 0;
  };
  return decorRules.things.map((t) => t.id).sort((a, b) => near(b) - near(a));
}

/** Earned things that lie on the shelf while there is room for them. */
export function waiting(view: DecorView): string[] {
  if (!view.places.includes(null)) return [];
  return decorRules.things.map((t) => t.id).filter((id) => earned(view, id) && !view.places.includes(id));
}

/** After a thing has found its place: the next thing and the next place, so that the hand goes on. */
export function onwards(view: DecorView, thing: string, place: number): { thing: string; place: number } {
  const free = [...view.places.keys()].map((i) => (place + 1 + i) % view.places.length);
  const next = waiting(view)[0];
  const room = free.find((i) => view.places[i] === null);
  return next !== undefined && room !== undefined ? { thing: next, place: room } : { thing, place };
}

const seenKey = "atlas.decor.seen";
/** Earned things the player has already been told about, on this device. */
export function unseen(view: DecorView): string[] {
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(seenKey) ?? "[]") as string[];
  } catch {
    // A private window tells everything anew.
  }
  return waiting(view).filter((id) => !seen.includes(id));
}
export function markSeen(view: DecorView): void {
  try {
    localStorage.setItem(seenKey, JSON.stringify(decorRules.things.map((t) => t.id).filter((id) => earned(view, id))));
  } catch {
    // The same.
  }
}
