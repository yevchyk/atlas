import type { NightPlan } from "@atlas/battle/field";
import { many, nights } from "../../ui/words";

/** What the watch thinks of the coming night. It has seen it played at these very walls, so it does not guess. */
export function watchSays({ held, tries }: NightPlan["odds"]): {
  tone: "good" | "even" | "bad";
  short: string;
  say: string;
} {
  const share = held / Math.max(1, tries);
  if (share > 0.85) return { tone: "good", short: "спи спокійно", say: "Дозорець певен: вистоїмо." };
  if (share > 0.25)
    return { tone: "even", short: "сили рівні", say: "Дозорець каже: сили рівні. Ще трохи мурів, і вистоїмо." };
  return { tone: "bad", short: "мури ще слабкі", say: "Дозорець каже: мури ще слабкі. Додай стін або людей." };
}

/** The number and its word stay on one line. */
const times = (n: number): string => many(n, ["раз", "рази", "разів"]).replace(" ", "\u00a0");

/** How he knows it: numbers of men say nothing about walls, but he has gone through this night in his head. */
export function watchKnows({ held, tries }: NightPlan["odds"]): string | null {
  if (tries < 1) return null;
  const how =
    held >= tries ? "щоразу замок стояв" : held > 0 ? `замок стояв ${times(held)}` : "замок не встояв жодного";
  return `Перебрав цю ніч у голові ${times(tries)}: ${how}.`;
}

/** For how long the walls hold as they are, once the nights ahead have been counted. */
export function holdsFor(count: number, week: number): string {
  if (count >= week) return "вистоїмо тиждень";
  return count === 1 ? "вистоїмо цю ніч" : `вистоїмо ${nights(count)} з ${week}`;
}
