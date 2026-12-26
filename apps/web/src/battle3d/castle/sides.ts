import type { SideWay } from "@atlas/battle/field";
import { type CastleSide, castleSides } from "@atlas/shared";
import { many } from "../../ui/words";

/** Words about the sides of a castle: which of them an army can come from, and what closes the others. */

type Ways = Record<CastleSide, SideWay>;

export const sideNames: Record<CastleSide, string> = {
  north: "Північ",
  east: "Схід",
  south: "Південь",
  west: "Захід",
};

/** Water that somebody can still cross, and what nobody comes through. */
const shut: Partial<Record<SideWay, string>> = { water: "вода", river: "вода", houses: "забудова" };

/** The sides an army on foot can come from. */
export const openSides = (ways: Ways): CastleSide[] =>
  castleSides.filter((s) => ways[s] === "land" || ways[s] === "bridge");

/** What the map itself guards: «Північ закриває вода». Empty when every side is open. */
export function guarded(ways: Ways): string {
  const closed = castleSides.flatMap((s) => (shut[ways[s]] ? [`${sideNames[s]} закриває ${shut[ways[s]]}`] : []));
  return closed.length > 0 ? `${closed.join(". ")}.` : "";
}

/** What a castle at a place would have to expect; null for a place too narrow for walls. */
export function besiegedFrom(ways: Ways | null): string {
  if (!ways) return "Тут затісно: мурів довкола замку не поставиш.";
  const open = openSides(ways).length;
  if (open === castleSides.length) return "Облога може прийти з усіх боків.";
  const from = open === 1 ? "лише з одного боку" : `з ${many(open, ["боку", "боків", "боків"])}`;
  return `Облога може прийти ${open === 0 ? "лише через воду" : from}. ${guarded(ways)}`;
}
