import {
  type Guard,
  guardCall,
  guarded,
  type PlayerNation,
  playerNationSchema,
  sameGuard,
  seededGuard,
  sightRulesSchema,
} from "@atlas/shared";
import { useState } from "react";
import landmarksJson from "../../../../content/world/landmarks.json";
import { nations } from "../battle3d/words";
import { GuardRow } from "../map/GuardLine";
import { GuardSign } from "../map/GuardSign";
import { type GuardAct, guardRules, MOST_STRENGTH } from "../map/guards";
import { Plate } from "../map/Plate";
import { SealSign } from "../map/SealSign";
import "../map/home.css";
import { InFrame } from "./InFrame";

const kinds = sightRulesSchema.parse(landmarksJson).kinds.map((k) => k.id);
const names = ["Музей бурштину", "Драматичний театр", "Музей війни", "Тарасу Шевченку", "Вежа Корнякта"];

/** «Варта» without a map and a server: the plate of a sight, a battle by a button, and which names get a guard at all. */
export function GuardModule() {
  const [own, setOwn] = useState<PlayerNation>("volnytsia");
  const [guard, setGuard] = useState<Guard | null>({ nation: "zona", strength: 2 });
  const [near, setNear] = useState(true);
  const [left, setLeft] = useState(guardRules.perDay);
  const [name, setName] = useState("Музей бурштину");
  const [kind, setKind] = useState("museum");
  const act = (what: GuardAct) => {
    if (what === "change") return setGuard({ nation: own, strength: 1 });
    setGuard({ nation: own, strength: what === "stand" ? 1 : (guard?.strength ?? 0) + 1 });
    setLeft((n) => n - 1);
  };
  const lose = () => setGuard(guard && guard.strength > 1 ? { ...guard, strength: guard.strength - 1 } : null);
  const all: Array<Guard | null> = [
    null,
    ...playerNationSchema.options.flatMap((nation) => [1, MOST_STRENGTH].map((strength) => ({ nation, strength }))),
  ];
  return (
    <div>
      <p>
        Я за{" "}
        <select value={own} onChange={(e) => setOwn(playerNationSchema.parse(e.target.value))}>
          {playerNationSchema.options.map((n) => (
            <option key={n} value={n}>
              {nations[n]}
            </option>
          ))}
        </select>{" "}
        <label>
          <input type="checkbox" checked={near} onChange={(e) => setNear(e.target.checked)} /> стою поруч
        </label>{" "}
        <button type="button" onClick={lose} disabled={!guard || guard.nation === own}>
          Програш, вибито третину
        </button>{" "}
        <button type="button" onClick={() => setLeft(guardRules.perDay)}>
          Новий день (лишилось {left})
        </button>
      </p>
      <p>
        {all.map((g) => (
          <button
            key={g ? `${g.nation}${g.strength}` : "none"}
            type="button"
            aria-pressed={sameGuard(g, guard)}
            onClick={() => setGuard(g)}
          >
            {g ? <GuardSign nation={g.nation} own={g.nation === own} size={26} /> : "нікого"}
          </button>
        ))}
      </p>
      <InFrame>
        <div className="fb">
          <div className="gh-bottom">
            <Plate art={<SealSign kind={kind} own size={62} />} title={name} sub="Печатка вже в щоденнику">
              <GuardRow
                guard={guard}
                own={own}
                near={near}
                left={left}
                call={guard && near ? guardCall({ id: name, kind }, guard, own, Date.now(), guardRules) : null}
                onAct={act}
              />
            </Plate>
          </div>
        </div>
      </InFrame>
      <h3>Де варта буває</h3>
      <p>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Назва місця" />{" "}
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Що це">
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>{" "}
        <b>{guarded({ name, kind }, guardRules) ? "варта є" : "без варти"}</b>
      </p>
      <p>
        {names.map((n) => (
          <button key={n} type="button" aria-pressed={n === name} onClick={() => setName(n)}>
            {n}
          </button>
        ))}
      </p>
      <h3>Як місто ділиться саме</h3>
      <ul>
        {["цей тиждень", "наступний", "за два тижні", "за три тижні"].map((said, weeks) => {
          const week = Array.from({ length: 300 }, (_, i) =>
            seededGuard(`${i}`, Date.now() + weeks * 7 * 86_400_000, guardRules),
          );
          const share = (n: PlayerNation | null) =>
            Math.round(week.filter((g) => (g?.nation ?? null) === n).length / 3);
          return (
            <li key={said}>
              {said}:{" "}
              {[...playerNationSchema.options, null]
                .map((n) => `${n ? nations[n] : "без варти"} ${share(n)}%`)
                .join(", ")}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
