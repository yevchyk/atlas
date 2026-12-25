import type { ReactNode } from "react";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./plate.css";

/** One thing on the way of a walker: its picture, its name, a word about it, and one key. */
export function Plate(p: {
  art: ReactNode;
  /** A level, or how many: on the corner of the picture. */
  mark?: ReactNode;
  title: string;
  sub?: ReactNode;
  /** A touch on the words; the key has a work of its own. */
  onWords?: () => void;
  /** The key. */
  children?: ReactNode;
}) {
  const words = (
    <>
      <span className="pl-art">
        {p.art}
        {p.mark && <i>{p.mark}</i>}
      </span>
      <span className="pl-words">
        <b>{p.title}</b>
        {p.sub && <small>{p.sub}</small>}
      </span>
    </>
  );
  return (
    <div className="pl">
      {p.onWords ? (
        <button type="button" className="pl-about" onClick={p.onWords}>
          {words}
        </button>
      ) : (
        <div className="pl-about">{words}</div>
      )}
      {p.children}
    </div>
  );
}
