import type { Balances, ResourceId } from "@atlas/shared";
import { wish } from "../battle3d/online/wish";
import { resources } from "../economy/wallet";
import { ResourceIcon } from "./Resource";
import { Sheet } from "./Sheet";
import "./purse.css";

/** The purse, opened: every resource by its name, what it is good for, and the way to more of it. */
export function Purse({
  balances,
  onFind,
  onClose,
}: {
  balances: Balances;
  /** The page is the map itself and shows the way. */
  onFind?: ((id: ResourceId) => void) | undefined;
  onClose: () => void;
}) {
  const find = (id: ResourceId) => {
    onClose();
    if (onFind) return onFind(id);
    wish.find = [id];
    window.location.hash = "#/";
  };
  return (
    <Sheet title="Скарбниця" onClose={onClose}>
      <ul className="pu">
        {resources.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => find(r.id)}>
              <ResourceIcon id={r.id} />
              <span>
                <b>{r.name}</b>
                <small>{r.uses}</small>
                <small className="pu-from">{r.found}</small>
              </span>
              <b className="pu-have">{balances[r.id].toLocaleString("uk-UA")}</b>
            </button>
          </li>
        ))}
      </ul>
      <p className="fb-hint">Торкнись, і мапа покаже, де взяти найближче.</p>
    </Sheet>
  );
}
