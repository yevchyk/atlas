import { useState } from "react";
import { Icon } from "../icons";
import { portraitOf } from "../portraits";
import { learned } from "./learned";
import "../battle3d.css";
import "./school.css";

/** The way into the first battle, until it has been fought or put off. `home`: it runs where the player stands. */
export function FirstCard({ home = false, onStart }: { home?: boolean; onStart: () => void }) {
  const [gone, setGone] = useState(learned.get);
  if (gone) return null;
  const face = portraitOf("kharakternyk");
  return (
    <section className="fb-first" aria-label="Перший бій">
      {face && <img src={face} alt="" />}
      <div>
        <h2>Перший бій</h2>
        <p>
          {home ? "Три хвилини на твоїй вулиці." : "Три хвилини, і ти знаєш головне."}{" "}
          <span>Ярема покаже, що до чого.</span>
        </p>
        <button type="button" className="fb-main" onClick={onStart}>
          Почати
        </button>
      </div>
      <button
        type="button"
        className="fb-first-off"
        aria-label="Не зараз"
        onClick={() => {
          learned.set();
          setGone(true);
        }}
      >
        <Icon name="close" size={16} />
      </button>
    </section>
  );
}
