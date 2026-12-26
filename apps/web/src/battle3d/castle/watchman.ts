import type { FieldContext, NightPlan } from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";
import { useEffect, useState } from "react";
import type { Answer, Question } from "./watchman.worker";

type Odds = NightPlan["odds"];
/** What the watchman says of some walls; while he counts the nights it is not `done`. */
export type Word = Omit<Answer, "id">;
/** How many nights he is sure of. */
export const heldOf = ({ nights }: Word): number => nights.filter(Boolean).length;

/** The finger rests so long before the watchman looks at the walls, milliseconds. */
const REST_MS = 350;
/** So many drawings he remembers: a piece is often taken away and put back. */
const KEPT = 40;

const seen = new Map<string, Word>();
let worker: Worker | null = null;
let asked = 0;
let answer: ((a: Answer) => void) | null = null;

/** He thinks away from the page: the drawing must not stop while he does. */
function ask(question: Omit<Question, "id">, listen: (word: Word) => void): void {
  try {
    worker ??= new Worker(new URL("./watchman.worker.ts", import.meta.url), { type: "module" });
  } catch {
    // No help from the browser: the walls are tried by hand.
    return;
  }
  const id = ++asked;
  answer = ({ id: of, ...word }) => of === id && listen(word);
  worker.onmessage = ({ data }: MessageEvent<Answer>) => answer?.(data);
  worker.postMessage({ id, ...question } satisfies Question);
}

export interface Watchman {
  /** What he says of the walls as they are drawn right now; null until he has seen how tonight goes. */
  now: Word | null;
  /** What he said when he had counted last, and whether the walls held more nights than the time before. */
  last: { word: Word; more: boolean } | null;
}

/**
 * The watchman of the walls that are being drawn: he plays tonight at them several times, with the same rules as the
 * server, and then the nights after it. `known` is what the server has said of tonight already.
 */
export function useWatchman(p: {
  map: FieldMap;
  tonight: FieldScenario;
  later: readonly FieldScenario[];
  context: FieldContext;
  tries: number;
  known: Odds | null;
}): Watchman {
  const { map, tonight, later, context, tries, known } = p;
  const key = JSON.stringify([map.id, tries, tonight, later.length]);
  const [word, setWord] = useState<{ key: string; word: Word } | null>(null);
  const [last, setLast] = useState<Watchman["last"]>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says everything about the nights
  useEffect(() => {
    if (seen.has(key)) return;
    let gone = false;
    const timer = setTimeout(
      () => {
        ask({ map, tonight, later, context, tries, known }, (said) => {
          if (said.done) seen.set(key, said);
          if (seen.size > KEPT) seen.delete(seen.keys().next().value as string);
          if (!gone) setWord({ key, word: said });
        });
      },
      known ? 0 : REST_MS,
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [key]);
  const now =
    word?.key === key
      ? word.word
      : (seen.get(key) ?? (known && { odds: known, nights: [known.held === known.tries], done: false }));
  if (now?.done && now !== last?.word) setLast({ word: now, more: last !== null && heldOf(now) > heldOf(last.word) });
  return { now, last };
}
