import type { ReactNode } from "react";
import "../battle3d/battle3d.css";
import "./ui.css";

/** Diamonds of a level: full ones are built. */
export function Levels({ level, most }: { level: number; most: number }) {
  return (
    <span className="fb-levels" role="img" aria-label={`Рівень ${level} з ${most}`}>
      {Array.from({ length: most }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: dots of a level never change places
        <i key={i} className={i < level ? "full" : ""} />
      ))}
    </span>
  );
}

/** One building of a yard: its painting, how high it is and what goes on in it. A touch opens it. */
export function HouseTile(p: {
  name: string;
  picture: string | null;
  /** Stands for the painting when there is none. */
  sign?: ReactNode;
  level: number;
  most: number;
  /** One line about now: what is being built, who waits. */
  now?: ReactNode;
  /** 0..1: how far the work or the store is. */
  part?: number | null;
  /** A number worth coming for. */
  ready?: number;
  bad?: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={`ui-house ${p.level > 0 ? "built" : ""} ${p.bad ? "bad" : ""}`}
      aria-haspopup="dialog"
      onClick={p.onOpen}
    >
      {p.picture ? <img src={p.picture} alt="" loading="lazy" /> : <span className="ui-house-sign">{p.sign}</span>}
      {(p.ready ?? 0) > 0 && <i className="ui-seal">{p.ready}</i>}
      <span className="ui-house-foot">
        <h3>{p.name}</h3>
        <Levels level={p.level} most={p.most} />
        {p.now && <small>{p.now}</small>}
        {p.part != null && (
          <span className="fb-bar">
            <i style={{ width: `${Math.round(Math.min(1, Math.max(0, p.part)) * 100)}%` }} />
          </span>
        )}
      </span>
    </button>
  );
}
