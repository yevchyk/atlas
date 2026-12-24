import type { ArmyView } from "@atlas/shared";
import { Ring } from "../../ui/Ring";
import { clock } from "../../ui/words";
import { anyPortraitOf } from "../portraits";
import { useWild } from "./useWild";
import "../battle3d.css";
import "./wild.css";

/** The nearest bands are listed, the rest are only marks on the map. */
const SHOWN = 4;

/** Fighters who wait on the map around the player, and a way to call those who are close enough. */
export function WildNearby({ onJoined }: { onJoined?: (army: ArmyView) => void }) {
  const { view, busy, said, call, restUntil } = useWild(0, onJoined);
  if (!view) return null;
  const bands = view.bands ?? [];
  return (
    <section className="wild-near">
      <h2>Поруч із тобою</h2>
      {view.bands === null && <p>Відкрий мапу з увімкненою геолокацією, і тут буде видно, хто поруч.</p>}
      {view.bands?.length === 0 && <p>Поруч нікого. Пройдися далі, у кожному районі свої.</p>}
      {restUntil && <p>Новачки звикають до твоїх. Наступних можна покликати о {clock(restUntil)}.</p>}
      {bands.length > 0 && (
        <ul className="ui-panel">
          {bands.slice(0, SHOWN).map((b) => {
            const here = b.steps <= view.takeSteps;
            const url = anyPortraitOf(b.troop);
            return (
              <li key={b.cell}>
                <Ring url={url} />
                <div>
                  <b>
                    {b.name}, {b.count}
                  </b>
                  <small>{here ? "зовсім поруч" : `приблизно ${b.steps * 300} м звідси`}</small>
                </div>
                {here && (
                  <button
                    type="button"
                    className="fb-main"
                    disabled={busy || restUntil !== null}
                    onClick={() => call(b)}
                  >
                    Покликати
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {bands.length > SHOWN && <p>І ще {bands.length - SHOWN} трохи далі, їх видно на мапі.</p>}
      {said && <p role="status">{said.text}</p>}
    </section>
  );
}
