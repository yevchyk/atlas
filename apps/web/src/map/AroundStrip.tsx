import { useEffect, useRef } from "react";
import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import { placeOf } from "../ui/art";
import { clock, far } from "../ui/words";
import type { Around } from "./around";
import { PlaceSign } from "./PlaceSign";
import { placeColor } from "./places";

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
  /** A chest is opened, an outpost emptied, a place for a new one looked at. */
  onSpot: (item: Around) => void;
  onCall: (band: NonNullable<Around["band"]>) => void;
}

/** So many cards are enough for a walk; the map shows the rest. */
const SHOWN = 14;
const verbs = {
  band: "Покликати",
  lair: "Напасти",
  castle: "Облога",
  chest: "Відкрити",
  outpost: "Забрати",
  site: "Поставити",
} as const;

/** Cards of everything around, the nearest first: a touch shows it on the map, the button acts. */
export function AroundStrip({ list, picked, busy, restUntil, asked, onPick, onSpot, onCall }: Props) {
  const row = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (picked)
      row.current
        ?.querySelector(`[data-key="${CSS.escape(picked)}"]`)
        ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [picked]);
  // What can be done here comes in a moment after the rest: the row starts with it, unless a thumb has moved the row.
  const touched = useRef(false);
  const first = list[0]?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new first card is the reason
  useEffect(() => {
    if (!touched.current) row.current?.scrollTo({ left: 0 });
  }, [first]);
  // Mines and mills stay on the map: a card is for what the player can do something with.
  const shown = list.filter((a) => a.kind !== "place").filter((a, i) => i < SHOWN || a.key === picked);
  if (shown.length === 0) {
    return (
      <p className="gh-say">{asked ? "Поруч нікого. Пройдися далі, у кожному районі свої." : "Дивимось, хто поруч…"}</p>
    );
  }
  return (
    <ul
      className="gh-around"
      ref={row}
      aria-label="Поруч"
      onPointerDown={() => {
        touched.current = true;
      }}
    >
      {shown.map((a) => {
        const url =
          "card" in a.picture
            ? anyPortraitOf(a.picture.card)
            : "building" in a.picture
              ? buildingOf(a.picture.building)
              : placeOf(a.picture.place);
        const tired = a.kind === "band" && restUntil !== null;
        return (
          <li
            key={a.key}
            data-key={a.key}
            data-kind={a.kind}
            className={`${a.open ? "open" : ""} ${a.key === picked ? "on" : ""} ${a.beast ? "beast" : ""}`}
          >
            <button type="button" className="gh-card" onClick={() => onPick(a)}>
              {url && <img src={url} alt="" loading="lazy" className={"place" in a.picture ? "whole" : ""} />}
              {!url && "place" in a.picture && (
                <span className="gh-sign" style={{ background: placeColor(a.picture.place) }}>
                  <PlaceSign kind={a.picture.place} />
                </span>
              )}
              {a.mark && <i>{a.beast ? "★" : a.mark}</i>}
              <span className="gh-title">
                <b>{a.title}</b>
                {a.open && tired ? (
                  <small className="why">Новачки звикають. Клич о {restUntil && clock(restUntil)}</small>
                ) : (
                  !a.open && (
                    <small>
                      {a.kind === "band" && "підуть з тобою, "}
                      {a.beast && "звір дня, "}
                      {far(a.metres)}
                    </small>
                  )
                )}
              </span>
            </button>
            {a.open && a.href && (
              <a className="fb-main" href={a.href}>
                {a.mine ? "Зайти" : a.kind !== "place" && verbs[a.kind]}
              </a>
            )}
            {a.open && a.spot && a.kind !== "place" && (
              <button type="button" className="fb-main" disabled={busy} onClick={() => onSpot(a)}>
                {verbs[a.kind]}
              </button>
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
