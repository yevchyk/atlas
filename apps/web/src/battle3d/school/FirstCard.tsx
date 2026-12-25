import { useState } from "react";
import { Icon } from "../icons";
import { learned } from "./learned";

/** The way into the first battle among the fields, until it has been fought or put off. */
export function FirstCard({ home = false, onStart }: { home?: boolean; onStart: () => void }) {
  const [gone, setGone] = useState(learned.get);
  if (gone) return null;
  return (
    <li className="bt-first">
      <button type="button" onClick={onStart}>
        <Icon name="book" size={26} />
        <span>
          <b>Перший бій</b>
          <small>{home ? "Три хвилини на твоїй вулиці" : "Три хвилини, і ти знаєш головне"}</small>
        </span>
      </button>
      <button
        type="button"
        aria-label="Не зараз"
        onClick={() => {
          learned.set();
          setGone(true);
        }}
      >
        <Icon name="close" size={14} />
      </button>
    </li>
  );
}
