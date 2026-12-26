import { useEffect } from "react";
import { sound } from "../../sound/player";
import { Icon } from "../icons";
import { holdsFor, watchSays } from "../online/watch";
import { heldOf, type Watchman, type Word } from "./watchman";

const lineOf = (word: Word, week: number): string =>
  word.nights[0] && week > 0 ? holdsFor(heldOf(word), week) : watchSays(word.odds).short;

/**
 * The watchman under the plan of the walls: how many of the nights ahead they hold, with the banner of the horde
 * for each of them. `hordes` are those who come, tonight first; nobody when no night is near. While he counts anew,
 * his last word stays.
 */
export function Watch({ now, last, hordes }: Watchman & { hordes: readonly string[] }) {
  const more = last?.more ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a feast for every time he has counted more
  useEffect(() => {
    if (!more) return;
    sound.play("order");
    sound.shake([20, 40, 30]);
  }, [last]);

  const said = now?.done ? now : last?.word;
  const counted = now?.nights ?? [];
  const line = said && lineOf(said, hordes.length);
  return (
    <p role="status" className={now?.done ? watchSays(now.odds).tone : "thinks"}>
      <b key={line} className={more ? "more" : undefined}>
        {line ?? "дозорець рахує…"}
      </b>
      {hordes.length > 0 && (
        <span className="fc-nights" aria-hidden="true">
          {hordes.map((id, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the nights stand in a row and never change places
            <i key={i} className={i < counted.length ? (counted[i] ? "held" : "lost") : undefined}>
              <Icon name={`horde-${id}`} size={18} />
            </i>
          ))}
        </span>
      )}
    </p>
  );
}
