import type { RefObject } from "react";
import { lessons } from "./lessons";
import "../battle3d.css";
import "./school.css";

/** The captain speaks: one thing at a time, and what he means glows on the field. */
export function Teacher(p: {
  box: RefObject<HTMLElement | null>;
  name: string;
  face: string | undefined;
  id: string;
  say: string;
  at: number;
  onSkip: () => void;
}) {
  return (
    <aside key={p.id} ref={p.box} className="fb-teacher" aria-live="polite">
      {p.face && <img src={p.face} alt="" />}
      <div>
        <b>{p.name}</b>
        <p>{p.say}</p>
        <footer>
          <span role="img" aria-label={`Урок ${p.at + 1} з ${lessons.length}`}>
            {lessons.map((l, i) => (
              <i key={l.id} className={i < p.at ? "past" : i === p.at ? "now" : ""} />
            ))}
          </span>
          <button type="button" onClick={p.onSkip}>
            Я вже вмію
          </button>
        </footer>
      </div>
    </aside>
  );
}
