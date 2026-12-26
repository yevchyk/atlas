import type { NightPlan } from "@atlas/battle/field";
import { useEffect, useState } from "react";
import { Icon } from "../battle3d/icons";
import { server } from "../battle3d/online/api";
import { watchSays } from "../battle3d/online/watch";
import { clock } from "../ui/words";

const HOUR = 3_600_000;
/** So long before it comes the horde is spoken of, however strong the walls are. */
const EVENING = 10 * HOUR;

/** Who comes to the player's castle tonight. Whoever has no castle has nobody to wait for. */
export function useTonight(castle: boolean): NightPlan | null {
  const [plan, setPlan] = useState<NightPlan | null>(null);
  useEffect(() => {
    if (!castle) return;
    let gone = false;
    server.nightPlan().then(
      (night) => !gone && setPlan(night),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [castle]);
  return plan;
}

/** Whether it is time to speak of the night: it is near, or the castle will not hold without its owner. */
export const worried = (plan: NightPlan, now = Date.now()): boolean =>
  Date.parse(plan.strikesAt) > now &&
  (watchSays(plan.odds).tone !== "good" || Date.parse(plan.strikesAt) - now < EVENING);

/**
 * When it comes, in a word: walls fight by themselves, and nobody has to wake up for them. The very hour stands on
 * the page of the night.
 */
export function comes(strikesAt: string): string {
  const hour = new Date(strikesAt).getHours();
  return hour >= 22 || hour < 6 ? "вночі" : `о ${clock(strikesAt)}`;
}

/** The banner of tonight's horde over the map, and what the watchman thinks of it. */
export function HordeSign({ plan }: { plan: NightPlan }) {
  const { tone, short } = watchSays(plan.odds);
  return (
    <a className="gh-plate" href="#/battles/night">
      <Icon name={`horde-${plan.horde.id}`} size={29} />
      <b>Орда {comes(plan.strikesAt)}</b>
      <small className={tone}>{short}</small>
    </a>
  );
}
