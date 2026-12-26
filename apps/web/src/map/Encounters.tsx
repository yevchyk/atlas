import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { wish } from "../battle3d/online/wish";
import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import { placeOf } from "../ui/art";
import { hrefOf } from "../ui/GameNav";
import { Price } from "../ui/Resource";
import { clock, far } from "../ui/words";
import { type Around, verbs } from "./around";
import { PlaceSign } from "./PlaceSign";
import { Plate } from "./Plate";
import { placeColor } from "./places";
import { inCircle, way } from "./reach";
import { Toward } from "./Toward";

interface Props {
  /** Plates that come before the things around: news of the night, the first battle. */
  lead: ReadonlyArray<{ key: string; plate: ReactNode }>;
  list: readonly Around[];
  /** The mark a player looks at, on the map and here. */
  picked: string | null;
  busy: boolean;
  /** Newcomers are resting: nobody else can be called until then, or so many metres from here. */
  restUntil: string | null;
  restWalk: number;
  /** Enough have been called today. */
  enough: boolean;
  /** The player is nobody's captain yet: people go only with somebody they know. */
  undecided: boolean;
  /** The server already knows where the player is. */
  asked: boolean;
  /** A thumb has turned to this plate, or to one that is not on the map. */
  onLook: (item: Around | null) => void;
  /** The way to it, please. */
  onShow: (item: Around) => void;
  /** All that is known about a place. */
  onAbout: (item: Around) => void;
  /** A chest is opened, an outpost emptied, a place for a new one looked at. */
  onSpot: (item: Around) => void;
  onCall: (band: NonNullable<Around["band"]>) => void;
}

/** So long the row stays where a thumb has left it, milliseconds. */
const READING_MS = 20_000;
/** A thumb has let go, and the row still glides. */
const GLIDE_MS = 1_600;
/** A row that has not moved for so long stands still. */
const STILL_MS = 120;

/** What is around, one plate at a time: what can be done here first, then the nearest. The rest is on the map. */
export function Encounters(p: Props) {
  const { list, lead, picked } = p;
  const row = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const touched = useRef(0);
  const touch = () => {
    touched.current = Date.now();
  };
  const place = list.findIndex((a) => a.key === picked);
  const first = lead[0]?.key ?? list[0]?.key;
  const last = useRef(picked);
  // The row stands on what is picked, wherever the order of the day puts it; otherwise it starts with what can be
  // done here, unless a thumb has just turned it to something else.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new first plate is a reason too
  useEffect(() => {
    const box = row.current;
    const idle = Date.now() - touched.current;
    const same = last.current === picked;
    last.current = picked;
    if (!box || idle < (place < 0 ? READING_MS : GLIDE_MS)) return;
    const left = place < 0 ? 0 : (lead.length + place) * box.clientWidth;
    if (Math.abs(box.scrollLeft - left) > 1) box.scrollTo({ left, behavior: same ? "instant" : "smooth" });
  }, [picked, place, lead.length, first]);
  const still = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(still.current), []);
  const moved = () => {
    clearTimeout(still.current);
    still.current = setTimeout(() => {
      const box = row.current;
      if (!box) return;
      const now = Math.round(box.scrollLeft / Math.max(1, box.clientWidth));
      setAt(now);
      // Only what a thumb has turned to: the row also moves by itself.
      if (Date.now() - touched.current > GLIDE_MS) return;
      const item = list[now - lead.length] ?? null;
      if ((item?.key ?? null) !== picked) p.onLook(item);
    }, STILL_MS);
  };
  const turn = (by: 1 | -1) => {
    touch();
    row.current?.scrollBy({ left: by * row.current.clientWidth, behavior: "smooth" });
  };

  const pages = [
    ...lead.map(({ key, plate }) => ({ key, open: true, kind: "news", plate })),
    ...list.map((a) => ({ key: a.key, open: a.open, kind: a.kind, plate: <Encounter {...p} item={a} /> })),
  ];
  if (pages.length === 0) {
    return (
      <p className="gh-say">
        {p.asked ? "Поруч нікого. Пройдися далі, у кожному районі свої." : "Дивимось, хто поруч…"}
      </p>
    );
  }
  const shown = Math.min(at, pages.length - 1);
  return (
    <section className="en" aria-label="Поруч">
      <ul className="en-row" ref={row} onScroll={moved} onTouchMove={touch} onWheel={touch}>
        {pages.map((page) => (
          <li key={page.key} data-key={page.key} data-kind={page.kind}>
            {page.plate}
          </li>
        ))}
      </ul>
      {pages.length > 1 && (
        <>
          <ol className="en-dots" aria-hidden="true">
            {pages.map((page, i) => (
              <li key={page.key} className={i === shown ? "on" : page.open ? "open" : ""} />
            ))}
          </ol>
          <button
            type="button"
            className="en-turn prev"
            aria-label="Попереднє"
            disabled={shown === 0}
            onClick={() => turn(-1)}
          >
            <Icon name="back" />
          </button>
          <button
            type="button"
            className="en-turn next"
            aria-label="Наступне"
            disabled={shown === pages.length - 1}
            onClick={() => turn(1)}
          >
            <Icon name="back" />
          </button>
        </>
      )}
    </section>
  );
}

/** To the page where a side is chosen; it leads back to the map. */
export function toChoice(): void {
  wish.back = hrefOf.map;
  window.location.hash = hrefOf.army;
}

/** What is said under the name: how far it is and what comes of it. */
function saying(a: Around, p: Props): string {
  const where = way(a.metres, a.over);
  if (a.kind === "band") {
    if (!a.open) return `${where}, і підуть з тобою`;
    if (p.undecided) return "Питають, за кого ти";
    if (p.restUntil === null) return "Підуть з тобою";
    if (p.enough) return "На сьогодні людей досить";
    return `Наступні підуть з тобою о ${clock(p.restUntil)}. Або пройди ${far(p.restWalk)}`;
  }
  if (a.kind === "place" && a.open) return "По жмені щодня";
  if (a.beast) return `Звір дня. ${where}`;
  if (a.kind === "wonder") return a.open ? "Дарує будівлю. Ти на місці" : `Дарує будівлю. ${far(a.metres)} звідси`;
  if (a.kind === "site") return "Збиратиме ресурси без тебе";
  if (a.whose) return `${a.whose}, ${far(a.metres)}`;
  return where;
}

function Encounter(p: Props & { item: Around }) {
  const { item: a, busy } = p;
  const url =
    "card" in a.picture
      ? anyPortraitOf(a.picture.card)
      : "building" in a.picture
        ? buildingOf(a.picture.building)
        : placeOf(a.picture.place);
  const tired = a.open && a.kind === "band" && p.restUntil !== null;
  const place = "place" in a.picture;
  return (
    <Plate
      art={
        url ? (
          <img src={url} alt="" loading="lazy" className={place ? "whole" : undefined} />
        ) : (
          "place" in a.picture && (
            <span className="gh-sign" style={{ background: placeColor(a.picture.place) }}>
              <PlaceSign kind={a.picture.place} />
            </span>
          )
        )
      }
      mark={a.beast ? "★" : a.mark}
      title={a.title}
      sub={
        <>
          {!inCircle(a.metres) && <Toward by={a.toward} />}
          {saying(a, p)}
        </>
      }
      onWords={() => (a.spot ? p.onAbout(a) : p.onShow(a))}
    >
      {tired ? null : (a.kind === "place" || a.kind === "outpost") && !a.open ? (
        <button type="button" className="fb-quiet" onClick={() => p.onAbout(a)}>
          Оглянути
        </button>
      ) : !a.open ? (
        <button type="button" className="fb-quiet" onClick={() => p.onShow(a)}>
          Показати
        </button>
      ) : a.href ? (
        <a className="fb-main" href={a.href}>
          {a.mine ? "Зайти" : verbs[a.kind]}
        </a>
      ) : (
        <button
          type="button"
          className="fb-main"
          disabled={busy}
          onClick={() => (!a.band ? p.onSpot(a) : p.undecided ? toChoice() : p.onCall(a.band))}
        >
          {a.handful ? <Price of={a.handful} sign="+" /> : a.band && p.undecided ? "Обрати" : verbs[a.kind]}
        </button>
      )}
    </Plate>
  );
}
