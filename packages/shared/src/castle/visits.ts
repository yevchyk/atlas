import { z } from "zod";
import type { PlayerNation } from "../content/models";
import type { Common } from "./decor";

/** content/castle/presents.json: what a guest can leave on the table of somebody's yard, once a day. */
export const presentRulesSchema = z.object({
  /** So many presents are seen on the table, the latest ones. */
  shown: z.number().int().positive(),
  /** How long a present stands there. */
  hours: z.number().positive(),
  presents: z.array(z.object({ id: z.string(), name: z.string(), line: z.string() })).min(1),
});
export type PresentRules = z.infer<typeof presentRulesSchema>;

/** Somebody who came by and left a present. */
export interface Guest {
  name: string;
  present: string;
  at: string;
  /** The guest's own castle, to come by in return. */
  castle: string | null;
}

/** GET /castles/:id/yard: somebody's yard as a guest sees it. Nothing of stores, fighters or walls. */
export interface YardView {
  id: string;
  owner: string;
  nation: PlayerNation;
  mine: boolean;
  /** Levels of the buildings and of the homes of the fighters. */
  levels: Record<string, number>;
  /** Things of the green, by place. */
  places: Common;
  /** On the table, the latest first. */
  presents: string[];
  /** My present of today is here already. */
  greeted: boolean;
  /** I have grown up to sieges: this castle can be besieged too. */
  siege: boolean;
}
