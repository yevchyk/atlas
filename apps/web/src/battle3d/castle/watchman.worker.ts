import { type FieldContext, type NightPlan, rehearse } from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";

type Odds = NightPlan["odds"];

/** What the watchman is asked: does the castle hold against this night, and against each of the nights after it? */
export interface Question {
  id: number;
  map: FieldMap;
  tonight: FieldScenario;
  later: readonly FieldScenario[];
  context: FieldContext;
  tries: number;
  /** Tonight has been tried by somebody already. */
  known: Odds | null;
}
/** What he says. He says it anew after every night he has counted. */
export interface Answer {
  id: number;
  odds: Odds;
  /** Which of the nights he is sure of, tonight first: those he has counted so far. */
  nights: boolean[];
  done: boolean;
}

/** A later night is his only when the castle holds so many times out of so many. */
const SURE = 3;
/** So many steps of a night go by before he looks whether the walls have been drawn anew. */
const LOOK = 12;
let latest = 0;
const breath = () => new Promise((resolve) => setTimeout(resolve));

/** Plays to the end; null when the walls have been drawn anew meanwhile. */
async function patiently<R>(id: number, work: Generator<undefined, R, undefined>): Promise<R | null> {
  let step = work.next();
  for (let n = 1; !step.done; n++) {
    if (n % LOOK === 0) {
      await breath();
      if (latest !== id) return null;
    }
    step = work.next();
  }
  return step.value;
}

self.onmessage = async ({ data }: MessageEvent<Question>) => {
  const { id, map, tonight, later, context, tries, known } = data;
  latest = id;
  const held = known ? known.held : await patiently(id, rehearse(map, tonight, context, tries));
  if (held === null) return;
  const odds = known ?? { held, tries };
  const nights = [odds.held === odds.tries];
  const say = (done: boolean) => self.postMessage({ id, odds, nights, done } satisfies Answer);
  // One weak night does not end the count: the next horde may be of another kind, and these walls enough for it.
  for (const night of later) {
    say(false);
    const sure = await patiently(id, rehearse(map, night, context, SURE, 1));
    if (sure === null) return;
    nights.push(sure === SURE);
  }
  say(true);
};
