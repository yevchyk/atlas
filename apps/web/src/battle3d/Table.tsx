import type { FieldScenario } from "@atlas/shared";
import type { ReactNode } from "react";
import { fieldOf } from "../ui/art";
import { Price } from "../ui/Resource";
import { rewards, scenarios } from "./data";
import { Icon } from "./icons";
import "./battle3d.css";
import "./camp.css";
import "./table.css";

/** What the table of battles is about right now, over its painting. */
export function Head({ over, name }: { over: string; name: string }) {
  return (
    <header className="bt-head">
      <p className="cp-line">
        <span>{over}</span>
      </p>
      <h2>{name}</h2>
    </header>
  );
}

/** The field nobody has won yet, or simply the next one. */
export function nextField(won: readonly string[]): FieldScenario | undefined {
  return scenarios.find((s) => !won.includes(s.id)) ?? scenarios[won.length % Math.max(1, scenarios.length)];
}

/** Ready battles, a line each: the ground, its name and what to do there. All of them pay the same. */
export function Fields(p: { onPick: (id: string) => void; children?: ReactNode }) {
  const [first] = scenarios;
  return (
    <section className="ui-panel bt-fields">
      <header>
        <h2>Поля для вправ</h2>
        {first && scenarios.every((s) => s.format === first.format) && <Price of={rewards[first.format]} />}
      </header>
      <ul>
        {scenarios.map((s) => (
          <li key={s.id}>
            <button type="button" aria-haspopup="dialog" onClick={() => p.onPick(s.id)}>
              <span className="bt-ground">
                <img src={fieldOf(s.id) ?? ""} alt="" draggable={false} />
              </span>
              <span>
                <b>{s.name}</b>
                {s.where && <small>{s.where}</small>}
              </span>
              <Icon name="next" size={15} />
            </button>
          </li>
        ))}
        {p.children}
      </ul>
    </section>
  );
}
