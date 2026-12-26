import { type DecorRules, type DecorView, decorRulesSchema, isEarned } from "@atlas/shared";
import json from "../../../../content/castle/decor.json";

/** Things of the green: what they are called, what they remember and what earns them. */
export const decorRules: DecorRules = decorRulesSchema.parse(json);
export const thingOf = (id: string) => decorRules.things.find((t) => t.id === id);

/** Things speak in turn: nobody hears the same words twice in a row. */
const spoken = new Map<string, number>();
export function wordsOf(id: string): { name: string; line: string } | null {
  const thing = thingOf(id);
  if (!thing) return null;
  const n = spoken.get(id) ?? Math.floor(Math.random() * thing.says.length);
  spoken.set(id, n + 1);
  return { name: thing.name, line: thing.says[n % thing.says.length] as string };
}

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

/** Whether the server has heard of fewer stamps than this device has, as far as the things ask for them. */
export const untold = (view: DecorView, stamps: number): boolean =>
  decorRules.things.some((t) => {
    const p = view.things[t.id];
    return "stamps" in t.for && p !== undefined && p.have < Math.min(stamps, p.of);
  });

/** Where the player has been, the latest first: names for the arrows of the signpost. */
export const beenTo = (stamps: ReadonlyArray<{ name: string }>): string[] =>
  [...new Set(stamps.map((s) => s.name))].slice(-5).reverse();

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

/**
 * What this device remembers of the shelf: `told` by the strip of good news, `seen` on the open shelf. A thing is
 * told about once, and the number on the key goes away as soon as the player has looked.
 */
export type Memory = "told" | "seen";
const keyOf = (memory: Memory) => `atlas.decor.${memory}`;

/** Earned things without a place that this device does not remember yet. */
export function fresh(view: DecorView, memory: Memory): string[] {
  let old: string[] = [];
  try {
    old = JSON.parse(localStorage.getItem(keyOf(memory)) ?? "[]") as string[];
  } catch {
    // A private window finds everything new.
  }
  return waiting(view).filter((id) => !old.includes(id));
}
export function remember(view: DecorView, memory: Memory): void {
  try {
    const all = decorRules.things.map((t) => t.id).filter((id) => earned(view, id));
    localStorage.setItem(keyOf(memory), JSON.stringify(all));
  } catch {
    // The same.
  }
}
