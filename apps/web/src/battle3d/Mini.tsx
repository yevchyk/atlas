import type { Roster } from "./data";
import { Icon } from "./icons";

/** A small card of a squad: the portrait, the kind of troops and how many of them. */
export function Mini(p: {
  id: string;
  known: Roster;
  mark: "plus" | "minus" | null;
  named?: boolean;
  /** Fighters in this squad; a full one by default. */
  count?: number;
  onTap: () => void;
}) {
  const troop = p.known.troops[p.id];
  const url = p.known.portraits[p.id];
  if (!troop) return null;
  return (
    <button type="button" className="fb-card" onClick={p.onTap} aria-label={troop.name}>
      {url ? (
        <img src={url} alt="" draggable={false} loading="lazy" />
      ) : (
        <span className="fb-card-blank">{troop.name}</span>
      )}
      <span className="fb-card-class">
        <Icon name={troop.class} size={14} />
      </span>
      {p.mark && (
        <span className="fb-card-hero">
          <Icon name={p.mark} size={12} />
        </span>
      )}
      <span className="fb-card-foot">{p.named ? <small>{troop.name}</small> : <b>{p.count ?? troop.count}</b>}</span>
    </button>
  );
}
