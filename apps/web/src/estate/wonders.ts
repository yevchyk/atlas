import { distanceMeters, type LatLng, type WondersView, type WonderView } from "@atlas/shared";
import { far } from "../ui/words";

/** Places of power on the phone: how far they are is counted here, and nobody is told. */

export interface Wonder extends WonderView {
  /** Metres from where the phone is; null when it does not know, or when nobody is asked to go. */
  away: number | null;
  /** Its house can be taken this very moment. */
  ready: boolean;
}

/** What can be taken first, then the own region, then by the way there; what must wait and what is taken last. */
export function sortWonders({ wonders, near }: WondersView, here: LatLng | null): Wonder[] {
  const rank = (w: Wonder): number => (w.taken ? 4 : w.ready ? 0 : w.task ? 1 : w.at ? 2 : 3);
  return wonders
    .map((w): Wonder => {
      const away = w.at && here ? distanceMeters(here, w.at) : null;
      const came = w.at !== null && (away === null ? near.includes(w.id) : away <= w.metres);
      const earned = w.task !== null && w.task.won >= w.task.need;
      return { ...w, away, ready: w.gives !== null && (came || earned) };
    })
    .sort((a, b) => rank(a) - rank(b) || (a.away ?? 0) - (b.away ?? 0));
}

/** "850 м", "4,2 км", "147 км": nobody counts the metres of a journey. */
export const journey = (metres: number): string =>
  metres < 10_000 ? far(metres) : `${Math.round(metres / 1000).toLocaleString("uk-UA")} км`;
