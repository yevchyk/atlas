import { useEffect, useRef } from "react";
import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import { clock, far } from "../ui/words";
import type { Around } from "./around";

interface Props {
  list: readonly Around[];
  /** The mark that was touched on the map. */
  picked: string | null;
  busy: boolean;
  /** Newcomers are resting: nobody else can be called until then. */
  restUntil: string | null;
  /** The server already knows where the player is. */
  asked: boolean;
  onPick: (item: Around) => void;
  onCall: (band: NonNullable<Around["band"]>) => void;
}

/** So many cards are enough for a walk; the map shows the rest. */
const SHOWN = 14;
const verbs = { band: "Покликати", lair: "Напасти", castle: "Облога" } as const;

/** Cards of everything around, the nearest first: a touch shows it on the map, the button acts. */
export function AroundStrip({ list, picked, busy, restUntil, asked, onPick, onCall }: Props) {
  const row = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (picked)
      row.current
        ?.querySelector(`[data-key="${CSS.escape(picked)}"]`)
        ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [picked]);
  const shown = list.filter((a, i) => i < SHOWN || a.key === picked);
  if (shown.length === 0) {
    return (
      <p className="gh-say">{asked ? "Поруч нікого. Пройдися далі, у кожному районі свої." : "Дивимось, хто поруч…"}</p>
    );
  }
  return (
    <ul className="gh-around" ref={row} aria-label="Поруч">
      {shown.map((a) => {
        const url = "card" in a.picture ? anyPortraitOf(a.picture.card) : buildingOf(a.picture.building);
        const tired = a.kind === "band" && restUntil !== null;
        return (
          <li
            key={a.key}
            data-key={a.key}
            data-kind={a.kind}
            className={`${a.open ? "open" : ""} ${a.key === picked ? "on" : ""}`}
          >
            <button type="button" className="gh-card" onClick={() => onPick(a)}>
              {url && <img src={url} alt="" loading="lazy" />}
              {a.mark && <i>{a.mark}</i>}
              <span>
                <b>{a.title}</b>
                {a.open && tired ? (
                  <small>о {restUntil && clock(restUntil)}</small>
                ) : (
                  (!a.open || a.mine) && <small>{far(a.metres)}</small>
                )}
              </span>
            </button>
            {a.open && a.href && (
              <a className="fb-main" href={a.href}>
                {a.mine ? "Укріпити" : verbs[a.kind]}
              </a>
            )}
            {a.open && a.band && !tired && (
              <button type="button" className="fb-main" disabled={busy} onClick={() => a.band && onCall(a.band)}>
                {verbs.band}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
