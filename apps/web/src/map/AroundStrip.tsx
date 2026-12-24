import { useEffect, useRef } from "react";
import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import { placeOf } from "../ui/art";
import { clock, far } from "../ui/words";
import { type Around, verbs } from "./around";
import { PlaceSign } from "./PlaceSign";
import { placeColor } from "./places";

interface Props {
  list: readonly Around[];
  /** The mark that was touched on the map. */
  picked: string | null;
  busy: boolean;
  /** Newcomers are resting: nobody else can be called until then. */
  restUntil: string | null;
  /** Enough have been called today. */
  enough: boolean;
  /** The server already knows where the player is. */
  asked: boolean;
  onPick: (item: Around) => void;
  /** A chest is opened, an outpost emptied, a place for a new one looked at. */
  onSpot: (item: Around) => void;
  onCall: (band: NonNullable<Around["band"]>) => void;
}

/** So long the row stays where a thumb has left it. */
const READING_MS = 20_000;

/** Cards of everything around, the nearest first: a touch shows it on the map, the button acts. */
export function AroundStrip({ list, picked, busy, restUntil, enough, asked, onPick, onSpot, onCall }: Props) {
  const row = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (picked)
      row.current
        ?.querySelector(`[data-key="${CSS.escape(picked)}"]`)
        ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [picked]);
  // What can be done here comes in a moment after the rest and changes with every street: the row starts with it,
  // unless a thumb has just moved the row.
  const touched = useRef(0);
  const first = list[0]?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new first card is the reason
  useEffect(() => {
    if (Date.now() - touched.current > READING_MS) row.current?.scrollTo({ left: 0 });
  }, [first]);
  if (list.length === 0) {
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
        touched.current = Date.now();
      }}
    >
      {list.map((a) => {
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
                  <small className="why">
                    {enough
                      ? "На сьогодні людей досить"
                      : `Військо відпочиває до ${restUntil && clock(restUntil)}. Або пройди кілька кварталів`}
                  </small>
                ) : (
                  !a.open && (
                    <small>
                      {a.kind === "band" && "підуть з тобою, "}
                      {a.beast && "звір дня, "}
                      {a.key === picked ? `підійди ще на ${far(a.metres)}` : far(a.metres)}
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
