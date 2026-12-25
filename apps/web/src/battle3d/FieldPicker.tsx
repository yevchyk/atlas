import type { FieldScenario } from "@atlas/shared";
import { useState } from "react";
import { fieldOf } from "../ui/art";
import { bossOf } from "./boss";
import { type Roster, scenarios } from "./data";
import "./battle3d.css";
import "./picker.css";

/** Who meets whom: the leader of the player's side and the most dangerous squad of the other. */
export function facesOf(s: FieldScenario, known: Roster): [string | undefined, string | undefined] {
  const mine = s[s.player].squads;
  const theirs = s[s.player === "attacker" ? "defender" : "attacker"].squads;
  const url = (q: (typeof mine)[number] | undefined) => q && known.portraits[q.hero?.model ?? q.troop];
  return [url(mine.find((q) => q.hero) ?? mine[0]), url(bossOf(theirs, known.troops))];
}

/** Two faces across a diagonal cut. */
export function Versus({ own, foe }: { own?: string; foe?: string }) {
  return (
    <span className="fb-versus">
      {own && <img src={own} alt="" />}
      {foe && <img src={foe} alt="" />}
    </span>
  );
}

/** Ready battles on the table: one of them comes forward, the button leads to its field. */
export function FieldPicker(p: { onPick: (id: string) => void }) {
  const [at, setAt] = useState(scenarios[0]?.id ?? "");
  return (
    <div className="fb-fields">
      <div className="fb-scenarios" role="radiogroup" aria-label="Поле бою">
        {scenarios.map((s) => (
          // biome-ignore lint/a11y/useSemanticElements: a field is chosen by its picture, not by a dot
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === at}
            className={s.id === at ? "on" : ""}
            onClick={() => (s.id === at ? p.onPick(at) : setAt(s.id))}
          >
            <img src={fieldOf(s.id) ?? ""} alt="" draggable={false} />
            <b>{s.name}</b>
          </button>
        ))}
      </div>
      <button type="button" className="fb-main wide" aria-haspopup="dialog" onClick={() => p.onPick(at)}>
        Зібрати військо
      </button>
    </div>
  );
}
