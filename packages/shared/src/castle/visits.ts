import { z } from "zod";
import type { PlayerNation } from "../content/models";
import type { Common } from "./decor";
import type { DuelScore } from "./duels";

/** content/castle/presents.json: what a guest can leave on the table of somebody's yard, once a day. */
export const presentRulesSchema = z.object({
  /** So many presents are seen on the table, the latest ones. */
  shown: z.number().int().positive(),
  /** How long a present stands there. */
  hours: z.number().positive(),
  presents: z.array(z.object({ id: z.string(), name: z.string(), line: z.string() })).min(1),
});
export type PresentRules = z.infer<typeof presentRulesSchema>;

/** Somebody who came by: with a present for the table, or with an army for a friendly battle. */
export interface Guest {
  name: string;
  at: string;
  present: string | null;
  /** Whether the copy of the owner's army has stood; null when the guest has not come to fight. */
  stood: boolean | null;
  /** The guest's own castle, to come by in return. */
  castle: string | null;
}

/** GET /castles/:id/host: who is calling. Told to anybody with the link, before they have a name in the game. */
export interface HostView {
  owner: string;
  /** What the castle is called. */
  name: string;
}

/** GET /castles/:id/yard: somebody's yard as a guest sees it. Nothing of stores, fighters or walls. */
export interface YardView {
  id: string;
  /** What the castle is called. */
  name: string;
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
  /** Our friendly battles, in my yard and in this one. */
  score: DuelScore;
}
