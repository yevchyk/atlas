import { periodBounds, periodOf } from "@atlas/shared";
import { useEffect, useState } from "react";
import objectsJson from "../../../../content/world/objects.json";
import { Icon } from "../battle3d/icons";
import { server } from "../battle3d/online/api";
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
export function Later({ stamps, now = Date.now() }: { stamps: number; now?: number }) {
  const [horde, setHorde] = useState<{ id: string; name: string; at: number; watch: string } | null>(null);
  useEffect(() => {
    // Whoever has no castle has nobody to wait for.
    server.nightPlan().then(
      ({ horde: { id, name }, strikesAt, odds }) =>
        setHorde({ id, name, at: Date.parse(strikesAt), watch: watchSays(odds).short }),
      () => undefined,
    );
  }, []);
  const title = nextTitle(stamps);
  return (
    <section className="dy-later" aria-label="Далі буде">
      <h3>Далі буде</h3>
      <ul>
        {horde && horde.at > now && (
          <li>
            <Icon name={`horde-${horde.id}`} size={24} />
            <a href="#/battles/night">
              Орда «{horde.name}» буде біля замку {whenWords(horde.at, now)}. Дозорець каже: {horde.watch}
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
