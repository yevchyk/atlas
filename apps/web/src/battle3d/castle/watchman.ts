import type { FieldContext, NightPlan } from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";
import { useEffect, useState } from "react";
import type { Answer, Question } from "./watchman.worker";

type Odds = NightPlan["odds"];

/** The finger rests so long before the watchman looks at the walls, milliseconds. */
const REST_MS = 350;
/** So many drawings he remembers: a piece is often taken away and put back. */
const KEPT = 40;

const seen = new Map<string, Odds>();
let worker: Worker | null = null;
let asked = 0;
let answer: ((a: Answer) => void) | null = null;

/** He thinks away from the page: the drawing must not stop while he does. */
function ask(question: Omit<Question, "id">, listen: (odds: Odds) => void): void {
  try {
    worker ??= new Worker(new URL("./watchman.worker.ts", import.meta.url), { type: "module" });
  } catch {
    // No help from the browser: the walls are tried by hand.
    return;
  }
  const id = ++asked;
  answer = (a) => a.id === id && listen({ held: a.held, tries: a.tries });
  worker.onmessage = ({ data }: MessageEvent<Answer>) => answer?.(data);
  worker.postMessage({ id, ...question } satisfies Question);
}

/**
 * What the watchman says of the walls as they are drawn right now: he plays the night at them several times, with
 * the same rules as the server. Null while he thinks. `known` is what the server has said already.
 */
export function useWatchman(p: {
  map: FieldMap;
  scenario: FieldScenario;
  context: FieldContext;
  tries: number;
  known: Odds | null;
}): Odds | null {
  const { map, scenario, context, tries, known } = p;
  const key = JSON.stringify([map.id, tries, scenario]);
  const [odds, setOdds] = useState<{ key: string; odds: Odds } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says everything about the scenario
  useEffect(() => {
    if (known || seen.has(key)) return;
    let gone = false;
    const timer = setTimeout(() => {
      ask({ map, scenario, context, tries }, (found) => {
        seen.set(key, found);
        if (seen.size > KEPT) seen.delete(seen.keys().next().value as string);
        if (!gone) setOdds({ key, odds: found });
      });
    }, REST_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [key, known]);
  return known ?? seen.get(key) ?? (odds?.key === key ? odds.odds : null);
}
