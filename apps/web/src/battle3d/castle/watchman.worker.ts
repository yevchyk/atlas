import { type FieldContext, playAlone, rehearsalSeed } from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";

/** What the watchman is asked: does the castle hold against this night? */
export interface Question {
  id: number;
  map: FieldMap;
  scenario: FieldScenario;
  context: FieldContext;
  tries: number;
}
export interface Answer {
  id: number;
  held: number;
  tries: number;
}

/** So many steps of a night go by before he looks whether the walls have been drawn anew. */
const LOOK = 12;
let latest = 0;
const breath = () => new Promise((resolve) => setTimeout(resolve));

self.onmessage = async ({ data }: MessageEvent<Question>) => {
  const { id, map, scenario, context, tries } = data;
  latest = id;
  let held = 0;
  for (let i = 0; i < tries; i++) {
    const night = playAlone(map, scenario, context, "night", rehearsalSeed(i));
    let step = night.next();
    for (let n = 1; !step.done; n++) {
      if (n % LOOK === 0) {
        await breath();
        if (latest !== id) return;
      }
      step = night.next();
    }
    if (step.value.winner !== "attacker") held += 1;
  }
  self.postMessage({ id, held, tries } satisfies Answer);
};
