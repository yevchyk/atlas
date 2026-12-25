import { Moment } from "../ui/Moment";
import { type Landmark, lineOf, type Stamp, titleOf } from "./landmarks";
import { SealSign } from "./SealSign";

/** The player has come to a real sight of the city: a stamp falls into the diary. */
export function NewStamp({
  place,
  stamps,
  onClose,
}: {
  place: Landmark;
  stamps: readonly Stamp[];
  onClose: () => void;
}) {
  const count = stamps.length;
  const [now, before] = [titleOf(count).name, titleOf(count - 1).name];
  return (
    <Moment
      over="Печатка в щоденник"
      title={place.name}
      art={<SealSign kind={place.kind} size={168} />}
      onClose={onClose}
    >
      <p>{lineOf(place, stamps)}</p>
      {now !== before && now && (
        <p>
          У місті тебе звуть <b>«{now}»</b>
        </p>
      )}
    </Moment>
  );
}
