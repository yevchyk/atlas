import type { NightPlan } from "@atlas/battle/field";
import { periodBounds, periodOf } from "@atlas/shared";
import objectsJson from "../../../../content/world/objects.json";
import { Icon } from "../battle3d/icons";
import { watchSays } from "../battle3d/online/watch";
import { clock, many } from "../ui/words";
import { nextTitle } from "./landmarks";

/** When the map is drawn anew: other chests, other lairs, another beast of the day. */
export function nextMap(now: number): number {
  return periodBounds(periodOf(now, objectsJson.periodHours), objectsJson.periodHours).end;
}

/** "сьогодні о 22:00", "завтра о 02:00". */
export function whenWords(at: number, now: number): string {
  const day = (ms: number) => new Date(ms).toDateString();
  return `${day(at) === day(now) ? "сьогодні" : "завтра"} о ${clock(new Date(at).toISOString())}`;
}

/** What waits for the player tonight and tomorrow: a reason to open the game again. */
export function Later({ stamps, night, now = Date.now() }: { stamps: number; night: NightPlan | null; now?: number }) {
  const strikes = night ? Date.parse(night.strikesAt) : 0;
  const title = nextTitle(stamps);
  return (
    <section className="dy-later" aria-label="Далі буде">
      <h3>Далі буде</h3>
      <ul>
        {night && strikes > now && (
          <li>
            <Icon name={`horde-${night.horde.id}`} size={24} />
            <a href="#/battles/night">
              Уночі до замку прийде «{night.horde.name}». Замок б'ється сам, поки ти спиш, а вранці розповість, як було.
              Дозорець каже: {watchSays(night.odds).short}
            </a>
          </li>
        )}
        <li>
          <Icon name="monster" />
          Нові скрині, лігва й інший звір дня: {whenWords(nextMap(now), now)}
        </li>
        {title && (
          <li>
            <Icon name="star" />
            <span>
              Ще {many(title.more, ["печатка", "печатки", "печаток"])}, і в місті тебе зватимуть «{title.name}»
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}
