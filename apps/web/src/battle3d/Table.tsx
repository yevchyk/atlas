import type { HomeField } from "@atlas/battle/field";
import type { FieldScenario } from "@atlas/shared";
import { type ReactNode, useMemo } from "react";
import { fieldOf, placeOf } from "../ui/art";
import { hrefOf } from "../ui/GameNav";
import { Price } from "../ui/Resource";
import { rewards, scenarios } from "./data";
import { Icon } from "./icons";
import { planOf } from "./plan";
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

/** The streets by the player's own castle; `none` before it stands, `lost` when the map is silent. */
export type Home = HomeField | "none" | "asked" | "lost";
export const hasGround = (home: Home): home is HomeField => typeof home === "object";
export const streetOf = ({ map }: HomeField): string => `${map.city}, ${map.name}`;

/** The field nobody has won yet, or simply the next one. */
export function nextField(won: readonly string[], home: Home): FieldScenario | undefined {
  const open = scenarios.filter((s) => !s.home || hasGround(home));
  return open.find((s) => !won.includes(s.id)) ?? open[won.length % Math.max(1, open.length)];
}

const homeWords = {
  none: "Заклади замок, і бій буде на твоїй вулиці",
  asked: "Шукаємо твою вулицю…",
  lost: "Мапа поки мовчить. Зазирни трохи згодом",
};

/** One's own block on a card, cut so that the castle is in the middle of what is seen. */
function Block({ home }: { home: HomeField }) {
  const plan = useMemo(() => planOf(home), [home]);
  // A card shows less than a half of the plan's height.
  const at = Math.min(100, Math.max(0, ((home.castle.y / home.map.size - 0.215) / 0.57) * 100));
  return <img src={plan} alt="" draggable={false} style={{ objectPosition: `50% ${at}%` }} />;
}

/** Ready battles, a line each: the ground, its name and what to do there. All of them pay the same. */
export function Fields(p: { onPick: (id: string) => void; home?: Home; children?: ReactNode }) {
  const [first] = scenarios;
  const { home } = p;
  const pick = (s: FieldScenario) => {
    if (s.home && home === "none") window.location.hash = hrefOf.castle;
    else p.onPick(s.id);
  };
  return (
    <section className="ui-panel bt-fields">
      <header>
        <h2>Поля для вправ</h2>
        {first && scenarios.every((s) => s.format === first.format) && <Price of={rewards[first.format]} />}
      </header>
      <ul>
        {scenarios.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              aria-haspopup={s.home && home === "none" ? undefined : "dialog"}
              disabled={s.home && (home === "asked" || home === "lost")}
              onClick={() => pick(s)}
            >
              <span className="bt-ground">
                {s.home && home && hasGround(home) ? (
                  <Block home={home} />
                ) : (
                  <img src={fieldOf(s.id) ?? placeOf("castle") ?? ""} alt="" draggable={false} />
                )}
              </span>
              <span>
                <b>{s.name}</b>
                <small>{s.home && home ? (hasGround(home) ? streetOf(home) : homeWords[home]) : s.where}</small>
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
