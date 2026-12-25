import { useEffect } from "react";
import { sound } from "../../sound/player";
import { holdsFor, watchSays } from "../online/watch";
import type { Watchman, Word } from "./watchman";

const lineOf = ({ odds, nights }: Word, week: number): string =>
  nights > 0 && week > 0 ? holdsFor(nights, week) : watchSays(odds).short;

/**
 * The watchman under the plan of the walls: how many nights in a row they hold, with a moon for each of them.
 * `week` is how many he counts; 0 when no night is near. While he counts anew, his last word stays.
 */
export function Watch({ now, last, week }: Watchman & { week: number }) {
  const more = last?.more ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a feast for every time he has counted more
  useEffect(() => {
    if (!more) return;
    sound.play("order");
    sound.shake([20, 40, 30]);
  }, [last]);

  const said = now?.done ? now : last?.word;
  const line = said && lineOf(said, week);
  return (
    <p role="status" className={now?.done ? watchSays(now.odds).tone : "thinks"}>
      <small>Дозорець</small>
      <b key={line} className={more ? "more" : undefined}>
        {line ?? "рахує…"}
      </b>
      {week > 0 && (
        <span className="fc-moons" aria-hidden="true">
          {Array.from({ length: week }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the nights stand in a row and never change places
            <i key={i} className={i < (now?.nights ?? 0) ? "lit" : undefined} />
          ))}
        </span>
      )}
    </p>
  );
}
