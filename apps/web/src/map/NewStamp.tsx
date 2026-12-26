import { Moment } from "../ui/Moment";
import { many } from "../ui/words";
import { type Landmark, lineOf, nextTitle, type Stamp, titleOf } from "./landmarks";
import { SealSign } from "./SealSign";
import { Tale } from "./Tale";

const dayWords = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("uk-UA", { day: "numeric", month: "long" });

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
  return (
    <Moment
      over={day ? `Печатка, ${dayWords(day)}` : "Печатка в щоденник"}
      title={place.name}
      art={<SealSign kind={place.kind} size={168} />}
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
  );
}
