import { type Guest, type PresentRules, presentRulesSchema } from "@atlas/shared";
import json from "../../../../content/castle/presents.json";

/** Presents that guests leave on the table of a yard: what there is, and who has been here. */
export const presentRules: PresentRules = presentRulesSchema.parse(json);
export const presentOf = (id: string) => presentRules.presents.find((p) => p.id === id);

/** What the table shows: the latest few. */
export const onTable = (guests: readonly Guest[]): string[] =>
  guests.slice(0, presentRules.shown).map((g) => g.present);

const key = "atlas.guests.told";
/** Those who came after this device was told about guests the last time, the latest first. */
export function newGuests(guests: readonly Guest[]): Guest[] {
  let last = "";
  try {
    last = localStorage.getItem(key) ?? "";
  } catch {
    // A private window tells everything anew.
  }
  return guests.filter((g) => g.at > last);
}
export function rememberGuests(guests: readonly Guest[]): void {
  try {
    if (guests[0]) localStorage.setItem(key, guests[0].at);
  } catch {
    // The same.
  }
}

/** Names in one line; they keep their endings, whoever it is. */
export function whoCame(guests: readonly Guest[]): string {
  const names = [...new Set(guests.map((g) => g.name))];
  return names.length > 2 ? `${names[0]} і ще ${names.length - 1}` : names.join(", ");
}
