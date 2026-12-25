import type { Guest } from "@atlas/shared";
import { Icon } from "../battle3d/icons";
import { Sheet } from "../ui/Sheet";
import { clock } from "../ui/words";
import { broughtBy } from "./presents";
import "./visit.css";

/** Who has come to my yard, with a present or with an army, and the way to come by in return. */
export function GuestList({ guests, onClose }: { guests: readonly Guest[]; onClose: () => void }) {
  return (
    <Sheet title="Гості" onClose={onClose}>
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
