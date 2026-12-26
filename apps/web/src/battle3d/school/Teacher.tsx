import type { RefObject } from "react";
import { lessons } from "./lessons";
import "../battle3d.css";
import "./school.css";

/**
 * The captain speaks: one thing at a time, and what he means glows on the field. The card is low: the field under it
 * is what he speaks about.
 */
export function Teacher(p: {
  box: RefObject<HTMLElement | null>;
  name: string;
  face: string | undefined;
  id: string;
  say: string;
  /** How far the lesson has come; nothing where he only asks. */
  at?: number;
  /** What the way out is called. */
  out: string;
  onOut: () => void;
}) {
  const { at } = p;
  return (
    <aside key={p.id} ref={p.box} className="fb-teacher" aria-live="polite">
      {p.face && <img src={p.face} alt="" />}
      <div>
        <header>
          <b>{p.name}</b>
          <button type="button" onClick={p.onOut}>
            {p.out}
          </button>
        </header>
        <p>{p.say}</p>
        {at !== undefined && (
          <span role="img" aria-label={`Урок ${at + 1} з ${lessons.length}`}>
            {lessons.map((l, i) => (
              <i key={l.id} className={i < at ? "past" : i === at ? "now" : ""} />
            ))}
          </span>
        )}
      </div>
    </aside>
  );
}
