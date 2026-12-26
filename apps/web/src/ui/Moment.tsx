import { type ReactNode, useEffect, useRef } from "react";
import { useBack } from "./back";
import "../battle3d/battle3d.css";
import "./ui.css";
import "./moment.css";

/** A glad moment on the whole screen: a chest opens, a level comes. One picture, few words, one button. */
export function Moment(p: {
  title: string;
  /** A line over the title. */
  over?: string;
  art: ReactNode;
  children?: ReactNode;
  button?: string;
  /** A small key beside the button. */
  aside?: ReactNode;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useBack(() => box.current?.close());
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  return (
    <dialog ref={box} className="mm" aria-label={p.title} onClose={p.onClose}>
      <div className="mm-page">
        <div className="mm-art">{p.art}</div>
        <div className="mm-words">
          {p.over && <small>{p.over}</small>}
          <h2>{p.title}</h2>
          {p.children}
        </div>
        <div className="mm-keys">
          {p.aside}
          <button type="button" className="fb-main" onClick={() => box.current?.close()}>
            {p.button ?? "Гаразд"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
