import type { Guest } from "@atlas/shared";
import { Icon } from "../battle3d/icons";
import { Sheet } from "../ui/Sheet";
import { clock } from "../ui/words";
import { broughtBy } from "./presents";
import "./visit.css";

/** Who has come to my yard, with a present or with an army, and the way to come by in return. */
export function GuestList(p: {
  guests: readonly Guest[];
  /** Sends somebody the way to this yard. */
  onInvite?: (() => void) | undefined;
  onClose: () => void;
}) {
  const { guests, onInvite, onClose } = p;
  return (
    <Sheet
      title="Гості"
      onClose={onClose}
      actions={
        onInvite && (
          <button type="button" className="fb-main wide" onClick={onInvite}>
            <Icon name="letter" size={26} />
            Покликати друга
          </button>
        )
      }
    >
      {guests.length === 0 && (
        <p>Гостей ще не було. Друг зайде за посиланням: лишить на столі гостинець або викличе твоїх на герць.</p>
      )}
      <ul className="vs-guests">
        {guests.map((g) => (
          <li key={`${g.name}.${g.at}`}>
            <Icon name={g.present === null ? "swords" : "gift"} size={34} />
            <p>
              <b>{g.name}</b>
              <small>
                {broughtBy(g)}, {clock(g.at)}
              </small>
            </p>
            {g.castle && (
              <a className="fb-quiet" href={`#/castle/guest/${g.castle}`}>
                У гості
              </a>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
