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
      art={<SealSign kind={place.kind} size={210} />}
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

/** The diary on the map: an old book with a ribbon. */
export function BookSign() {
  return (
    <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true">
      <path d="M8 6h21c2 0 3 1 3 3v23H11c-2 0-4-1-4-3V8c0-1 0-2 1-2z" fill="#6b2f1d" />
      <path d="M11 6h18c2 0 3 1 3 3v19H11z" fill="#8f4527" />
      <path d="M10 28h22v5H11c-3 0-3-5-1-5z" fill="#ecdcb8" />
      <path d="M10 30h22M10 31.500h22" stroke="#b9a274" strokeWidth="0.800" />
      <path d="M24 6h4v15l-2-2.500L24 21z" fill="#d9a03a" />
      <circle cx="18" cy="17" r="4.500" fill="none" stroke="#e8c27a" strokeWidth="1.500" />
      <path d="M18 10.500v2M18 21.500v2M11.500 17h2M22.500 17h2" stroke="#e8c27a" strokeWidth="1.500" />
    </svg>
  );
}
