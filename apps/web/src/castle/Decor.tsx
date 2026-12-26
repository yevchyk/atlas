import { type DecorView, isEarned } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { decorOf } from "../ui/art";
import { useBack } from "../ui/back";
import { decorRules, onwards, shelf, thingOf } from "./shelf";
import "./decor.css";

/** The shelf under the green: what the owner has earned, and where to put it. Pure view, orders go up. */
export function Decor({
  view,
  place,
  arrows = [],
  onPlace,
  onPut,
  onLetter,
  onClose,
}: {
  view: DecorView;
  /** What is written on the signpost: from afar nobody reads it. */
  arrows?: readonly string[];
  /** The chosen place of the green. */
  place: number;
  onPlace: (place: number) => void;
  /** `null` takes the thing back to the shelf. */
  onPut: (thing: string, place: number | null) => void;
  onLetter: () => void;
  onClose: () => void;
}) {
  useBack(onClose);
  // Things do not change places under the finger.
  const [order] = useState(() => shelf(view));
  const [thing, setThing] = useState(() => view.places[place] ?? onwards(view, order[0] as string, place - 1).thing);
  const row = useRef<HTMLUListElement>(null);
  const about = thingOf(thing);
  const progress = view.things[thing];
  const mine = progress !== undefined && isEarned(progress);
  const stands = view.places.indexOf(thing);
  /** Guests earn this one: the way to it is a letter to a friend. */
  const calls = !mine && about !== undefined && "guests" in about.for;

  // A touch on a thing in the yard takes it in hand here too.
  const there = view.places[place] ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another place changes what is in hand
  useEffect(() => {
    if (there) setThing(there);
  }, [place]);
  useEffect(() => {
    row.current
      ?.querySelector(`[data-thing="${thing}"]`)
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [thing]);

  const put = () => {
    if (stands === place) {
      onPut(thing, null);
      return;
    }
    const next = onwards(
      { ...view, places: view.places.map((t, i) => (i === place ? thing : t === thing ? null : t)) },
      thing,
      place,
    );
    onPut(thing, place);
    // The thing just put stays in hand when nothing else waits.
    if (next.place !== place) {
      setThing(next.thing);
      onPlace(next.place);
    }
  };
  const word = !mine
    ? progress && progress.of > 1
      ? `${progress.have} з ${progress.of}`
      : "Ще попереду"
    : stands === place
      ? "Прибрати"
      : stands >= 0
        ? "Переставити сюди"
        : "Поставити";

  return (
    <section className="yd" aria-label="Прикраси">
      <header>
        <button type="button" className="fb-round" aria-label="Готово" onClick={onClose}>
          <Icon name="back" />
        </button>
        <h2>Прикраси</h2>
      </header>
      <ul ref={row}>
        {order.map((id) => {
          const p = view.things[id];
          const has = p !== undefined && isEarned(p);
          const t = thingOf(id);
          return (
            <li key={id}>
              <button
                type="button"
                data-thing={id}
                className={has ? "" : "yet"}
                aria-pressed={id === thing}
                aria-label={has ? t?.name : `${t?.name}: ${t?.how}`}
                onClick={() => setThing(id)}
              >
                <img src={decorOf(id) ?? ""} alt="" draggable={false} />
                {!has && <small>{t?.hint}</small>}
                {view.places.includes(id) && <Icon name="tick" size={15} />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="yd-about" aria-live="polite">
        <b>{about?.name}</b>
        <small>
          {!mine
            ? about?.how
            : thing === "waymark" && arrows.length > 0
              ? `На стрілках: ${arrows.join(", ")}.`
              : about?.memory}
          {calls && progress && progress.have > 0 && ` Уже було: ${progress.have}.`}
        </small>
      </p>
      <div className="yd-keys">
        <button
          type="button"
          className={stands === place && mine ? "fb-quiet" : "fb-main"}
          disabled={!mine && !calls}
          onClick={calls ? onLetter : put}
        >
          {calls ? "Покликати друга" : word}
        </button>
        <button type="button" className="fb-quiet" aria-label="Листівка з двором" onClick={onLetter}>
          <img src={decorOf("postcard") ?? ""} alt="" />
        </button>
      </div>
    </section>
  );
}

/** How many places the green has: the first empty one is the one to begin with. */
export const firstPlace = (view: DecorView): number => {
  const free = view.places.indexOf(null);
  // The front row is the closest to the hand.
  const front = [4, 5, 2, 3, 0, 1].find((i) => i < decorRules.places && view.places[i] === null);
  return front ?? Math.max(0, free);
};
