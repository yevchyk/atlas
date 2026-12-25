import { castleName, castleNamesSchema, readCastleName } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import json from "../../../../content/castle/names.json";
import { sound } from "../sound/player";
import { Sheet } from "../ui/Sheet";
import "./naming.css";

const names = castleNamesSchema.parse(json);
/** The height of one word on a wheel, as in naming.css. */
const row = 46;

/** Two wheels of words: together they make the name of the castle. Pure view, the choice goes up. */
export function Naming(p: { name: string; busy?: boolean; onName: (name: string) => void; onClose: () => void }) {
  const [[a, b], setPair] = useState(() => readCastleName(names, p.name) ?? ([0, 0] as const));
  /** Changes when the wheels are turned by chance and not by a finger. */
  const [spin, setSpin] = useState(0);
  const name = castleName(names, a, b);
  const is = names.second[b]?.is;
  const chance = () => {
    const any = (list: readonly unknown[], not: number) =>
      (not + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    setPair([any(names.first, a), any(names.second, b)]);
    setSpin(spin + 1);
    sound.play("peg");
  };
  return (
    <Sheet
      title={name}
      onClose={p.onClose}
      actions={
        <>
          <button type="button" className="fb-quiet" onClick={chance}>
            Навмання
          </button>
          <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onName(name)}>
            Хай буде так
          </button>
        </>
      }
    >
      <div className="nm">
        <Wheel
          label="Перше слово"
          words={names.first.map((f) => f[is === "she" ? 1 : is === "it" ? 2 : 0])}
          at={a}
          spin={spin}
          onTurn={(i) => setPair([i, b])}
        />
        <Wheel
          label="Друге слово"
          words={names.second.map((s) => s.word)}
          at={b}
          spin={spin}
          onTurn={(i) => setPair([a, i])}
        />
      </div>
    </Sheet>
  );
}

/** A list under a finger: whatever stops in the middle is chosen. */
function Wheel(p: { label: string; words: readonly string[]; at: number; spin: number; onTurn: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { at, spin } = p;
  const first = useRef(at);
  first.current = at;
  // Only chance turns the wheel by itself; under a finger it is already where it should be.
  useEffect(() => {
    box.current?.scrollTo({ top: first.current * row, behavior: spin ? "smooth" : "instant" });
  }, [spin]);
  return (
    <div
      ref={box}
      className="nm-wheel"
      role="listbox"
      aria-label={p.label}
      tabIndex={0}
      onScroll={(e) => {
        const i = Math.min(p.words.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / row)));
        if (i !== at) p.onTurn(i);
      }}
    >
      {p.words.map((word, i) => (
        <button
          key={word}
          type="button"
          role="option"
          aria-selected={i === at}
          tabIndex={-1}
          onClick={() => box.current?.scrollTo({ top: i * row, behavior: "smooth" })}
        >
          {word}
        </button>
      ))}
    </div>
  );
}
