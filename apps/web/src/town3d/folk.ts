import { folkWordsSchema, type PlayerNation } from "@atlas/shared";
import json from "../../../../content/town/says.json";

const words = folkWordsSchema.parse(json);

const cards = new Set(words.cards);
/** Whether these words are worth a postcard: few are. */
export const worthSending = (line: string): boolean => cards.has(line);

/** What became of the wicker fence when the first real wall stood. */
export const oldFence = (nation: PlayerNation): string => words.walls[nation] ?? "";

/** Everything somebody of the town can say at this hour; the words of the night come first. */
export function wordsOfFolk(who: string, nation: PlayerNation, dark: boolean): string[] {
  const about = words.people[who];
  if (!about) return [];
  const fighter = words.people.fighter;
  const { says = fighter?.says ?? [], night = about.says ? [] : (fighter?.night ?? []) } = about;
  const home = who === "man" || who === "woman" ? (words.home[nation] ?? []) : [];
  return [...(dark ? night : []), ...says, ...home];
}

/** They speak in turn: nobody hears the same words twice in a row. */
const spoken = new Map<string, number>();
export function folkSays(who: string, nation: PlayerNation, dark: boolean): { name: string; line: string } | null {
  const all = wordsOfFolk(who, nation, dark);
  const n = spoken.get(who) ?? 0;
  const line = all[n % all.length];
  if (!line) return null;
  spoken.set(who, n + 1);
  return { name: words.people[who]?.name ?? "", line };
}
