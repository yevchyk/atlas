import { type StrategyId, strategyIds } from "@atlas/battle/field";
import { useState } from "react";
import { doctrines } from "./words";

/** Under the player's own hand those who wait do it for a word, not for the enemy. */
const own: typeof doctrines = {
  ...doctrines,
  defensive: { name: "Чекати слова", about: "Стоять і б'ють тих, хто підійшов. Решта за твоїм наказом." },
};

/** Before the battle: one button. How the squads behave on their own is for those who ask. */
export function Deploy(p: {
  doctrine: StrategyId;
  /** Some of the squads are only hired. */
  hired: boolean;
  onDoctrine: (d: StrategyId) => void;
  onStart: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fb-acts">
      <button
        type="button"
        className="fb-quiet fb-doctrine"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <small>Тактика</small>
        <b>{own[p.doctrine].name}</b>
      </button>
      <button type="button" className="fb-main" onClick={p.onStart}>
        До бою
      </button>
      {open && (
        <ul className="fb-panel fb-tactics">
          {strategyIds
            .filter((d) => p.hired || d !== "protect-temporary")
            .map((d) => (
              <li key={d}>
                <button
                  type="button"
                  className={d === p.doctrine ? "on" : ""}
                  aria-pressed={d === p.doctrine}
                  onClick={() => {
                    p.onDoctrine(d);
                    setOpen(false);
                  }}
                >
                  <b>{own[d].name}</b>
                  <small>{own[d].about}</small>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
