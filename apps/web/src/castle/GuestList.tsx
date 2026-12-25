import type { Guest } from "@atlas/shared";
import { Icon } from "../battle3d/icons";
import { Sheet } from "../ui/Sheet";
import { clock } from "../ui/words";
import { presentOf } from "./presents";
import "./visit.css";

/** Whose presents stand on the table of my yard, and the way to come by in return. */
export function GuestList({ guests, onClose }: { guests: readonly Guest[]; onClose: () => void }) {
  return (
    <Sheet title="Гості" onClose={onClose}>
      <ul className="vs-guests">
        {guests.map((g) => (
          <li key={`${g.name}.${g.at}`}>
            <Icon name="gift" size={34} />
            <p>
              <b>{g.name}</b>
              <small>
                {presentOf(g.present)?.name ?? "Гостинець"}, {clock(g.at)}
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
