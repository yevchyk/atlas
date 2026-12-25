import type { NightPlan } from "@atlas/battle/field";

/** What the watch thinks of the coming night. It has seen it played at these very walls, so it does not guess. */
export function watchSays({ held, tries }: NightPlan["odds"]): {
  tone: "good" | "even" | "bad";
  short: string;
  say: string;
} {
  const share = held / Math.max(1, tries);
  if (share > 0.85) return { tone: "good", short: "вистоїмо", say: "Дозорець певен: вистоїмо." };
  if (share > 0.25) return { tone: "even", short: "або ми, або вони", say: "Дозорець не спить: або ми, або вони." };
  return { tone: "bad", short: "самі не вистоїмо", say: "Дозорець просить людей на стіни: самі не вистоїмо." };
}
