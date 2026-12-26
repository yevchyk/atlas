import type { PlayerNation, WallsView } from "@atlas/shared";
import { oldFence } from "../town3d/folk";

const bare = (w: WallsView): boolean => w.ring === 0 && !w.gate && w.towers === 0;

/** What the strip of news says when new walls have come out of the ground. */
export function wallNews(since: WallsView, now: WallsView, nation: PlayerNation): { say: string; about?: string } {
  if (bare(since)) return { say: "Тепер це замок", about: oldFence(nation) };
  if (since.broken > now.broken) return { say: "Мури знов цілі", about: "Наче й не було тієї облоги" };
  const towers = now.towers - since.towers;
  if (towers > 0) return { say: towers > 1 ? "Нові вежі" : "Нова вежа", about: `Усього: ${now.towers}` };
  if (now.gate && !since.gate) return { say: "Брама стоїть", about: "Чужі нехай стукають" };
  return now.ring === 100
    ? { say: "Кільце замкнуто", about: "Паркан довкола всього двору" }
    : { say: "Паркан виріс", about: "Кільце ще не замкнуте" };
}
