import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "../battle3d/icons";
import { useBack } from "./back";
import "../battle3d/battle3d.css";
import "./ui.css";

/** A panel that comes from below over the page: one thing in full, and what can be done with it. */
export function Sheet(p: {
  title: string;
  /** The picture over the panel. */
  art?: ReactNode;
  /** The picture is a portrait: the face stays in sight. */
  face?: boolean;
  /** Next to the title: a level, a strength. */
  aside?: ReactNode;
  children: ReactNode;
  /** The main thing to do, always in sight at the bottom. */
  actions?: ReactNode;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useBack(() => box.current?.close());
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      className="ui-sheet"
      aria-label={p.title}
      onClose={p.onClose}
      onClick={(e) => e.target === box.current && box.current?.close()}
      onKeyDown={() => undefined}
    >
      <div className="ui-sheet-box">
        {p.art && <div className={`ui-sheet-art ${p.face ? "face" : ""}`}>{p.art}</div>}
        <header>
          <h2>{p.title}</h2>
          {p.aside}
          <button type="button" className="fb-round" aria-label="Закрити" onClick={() => box.current?.close()}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="ui-sheet-body">{p.children}</div>
        {p.actions && <footer>{p.actions}</footer>}
      </div>
    </dialog>
  );
}
