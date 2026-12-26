import { useState } from "react";
import { Icon } from "../battle3d/icons";
import { waxOf } from "../ui/art";
import { Letter } from "../ui/Letter";
import { Moment } from "../ui/Moment";
import type { Postcard } from "../ui/postcard";
import { many } from "../ui/words";
import { type Landmark, lineOf, nextTitle, type Stamp, titleOf } from "./landmarks";
import { SealSign } from "./SealSign";
import { Tale } from "./Tale";

const dayWords = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("uk-UA", { day: "numeric", month: "long" });

/** The seal and its line on a sheet of paper. It does not say when it was taken: a friend need not know who was where. */
export function cardOfSeal(place: Pick<Landmark, "id" | "kind" | "name">, stamps: readonly Stamp[]): Postcard | null {
  const seal = waxOf(place.kind, true) ?? waxOf("sight", true);
  return seal ? { seal, title: place.name, lines: [lineOf(place, stamps)] } : null;
}

/** A stamp of a real sight: it has just fallen into the diary, or somebody turns the pages back to it. */
export function NewStamp({
  place,
  stamps,
  day,
  onClose,
}: {
  place: Landmark;
  stamps: readonly Stamp[];
  /** The day of an old one. */
  day?: string;
  onClose: () => void;
}) {
  const count = stamps.length;
  const [now, before] = [titleOf(count).name, titleOf(count - 1).name];
  const next = nextTitle(count);
  const [letter, setLetter] = useState<Postcard | null>(null);
  // A memorial is no picture for fun.
  const card = place.kind === "monument" ? null : cardOfSeal(place, stamps);
  return (
    <>
      <Moment
        over={day ? `Печатка, ${dayWords(day)}` : "Печатка в щоденник"}
        title={place.name}
        art={<SealSign kind={place.kind} size={168} />}
        aside={
          card && (
            <button type="button" className="fb-round" aria-label="Листівка для друзів" onClick={() => setLetter(card)}>
              <Icon name="letter" size={26} />
            </button>
          )
        }
        onClose={onClose}
      >
        <p>{lineOf(place, stamps)}</p>
        <Tale place={place} />
        {!day && now !== before && now ? (
          <p>
            У місті тебе звуть <b>«{now}»</b>
          </p>
        ) : (
          !day &&
          next && (
            <p>
              <small>
                Ще {many(next.more, ["печатка", "печатки", "печаток"])}, і тебе зватимуть «{next.name}»
              </small>
            </p>
          )
        )}
      </Moment>
      {letter && <Letter card={letter} onClose={() => setLetter(null)} />}
    </>
  );
}
