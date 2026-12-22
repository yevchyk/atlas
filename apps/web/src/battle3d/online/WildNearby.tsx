import type { ArmyView, WildView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api";
import { portraitOf } from "../portraits";
import { server } from "./api";
import "./wild.css";

/** The nearest bands are listed, the rest are only marks on the map. */
const SHOWN = 4;

/** Fighters who wait on the map around the player, and a way to call those who are close enough. */
export function WildNearby({
  moved = 0,
  onSeen,
  onJoined,
}: {
  /** Changes when the player has moved: time to look around again. */
  moved?: number;
  onSeen?: (view: WildView) => void;
  onJoined?: (army: ArmyView) => void;
}) {
  const [view, setView] = useState<WildView | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const look = useCallback(
    () =>
      server
        .wild()
        .then((next) => {
          setView(next);
          onSeen?.(next);
        })
        .catch(() => undefined),
    [onSeen],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `moved` is the reason to look again
  useEffect(() => {
    void look();
  }, [look, moved]);

  const call = async (cell: string, name: string) => {
    setBusy(true);
    try {
      const { army, taken } = await server.meet(cell);
      setSaid(`${name}: +${Object.values(taken)[0] ?? 0} до твого війська`);
      onJoined?.(army);
      await look();
    } catch (error) {
      setSaid(error instanceof ApiError ? error.message : "Немає зв'язку з сервером.");
    } finally {
      setBusy(false);
    }
  };

  if (!view) return null;
  const rest = view.restUntil
    ? new Date(view.restUntil).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })
    : null;
  const bands = view.bands ?? [];
  return (
    <section className="wild-near">
      <h2>Поруч із тобою</h2>
      {view.bands === null && <p>Відкрий мапу з увімкненою геолокацією, і тут буде видно, хто поруч.</p>}
      {view.bands?.length === 0 && <p>Поруч нікого. Пройдися далі, у кожному районі свої.</p>}
      {rest && <p>Новачки звикають до твоїх. Наступних можна покликати о {rest}.</p>}
      <ul>
        {bands.slice(0, SHOWN).map((b) => {
          const here = b.steps <= view.takeSteps;
          return (
            <li key={b.cell}>
              {portraitOf(b.troop) ? <img src={portraitOf(b.troop) ?? ""} alt="" /> : <span />}
              <div>
                <b>
                  {b.name}, {b.count}
                </b>
                <small>{here ? "зовсім поруч" : `приблизно ${b.steps * 300} м звідси`}</small>
              </div>
              {here && (
                <button type="button" disabled={busy || rest !== null} onClick={() => call(b.cell, b.name)}>
                  Покликати
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {bands.length > SHOWN && <p>І ще {bands.length - SHOWN} трохи далі, їх видно на мапі.</p>}
      {said && <p role="status">{said}</p>}
    </section>
  );
}
