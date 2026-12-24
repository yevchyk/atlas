import type { FieldScenario } from "@atlas/shared";
import { useEffect, useRef } from "react";
import { type Roster, scenarios } from "./data";
import "./battle3d.css";
import "./picker.css";

/** Who meets whom: the leader of the player's side and the most dangerous squad of the other. */
export function facesOf(s: FieldScenario, known: Roster): [string | undefined, string | undefined] {
  const mine = s[s.player].squads;
  const theirs = s[s.player === "attacker" ? "defender" : "attacker"].squads;
  const url = (q: (typeof mine)[number] | undefined) => q && known.portraits[q.hero?.model ?? q.troop];
  return [url(mine.find((q) => q.hero) ?? mine[0]), url(theirs.at(-1))];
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

/** Ready battles in one row under the thumb; a touch opens one. */
export function FieldPicker(p: { known: Roster; pick: string | null; onPick: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another field is the reason to move
  useEffect(() => {
    const box = row.current;
    const card = box?.querySelector<HTMLElement>(".on");
    if (box && card)
      box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: "smooth" });
  }, [p.pick]);
  return (
    <div className="fb-scenarios" ref={row}>
      {scenarios.map((s) => {
        const [own, foe] = facesOf(s, p.known);
        return (
          <button
            key={s.id}
            type="button"
            aria-haspopup="dialog"
            className={s.id === p.pick ? "on" : ""}
            onClick={() => p.onPick(s.id)}
          >
            <Versus {...(own ? { own } : {})} {...(foe ? { foe } : {})} />
            <b>{s.name}</b>
          </button>
        );
      })}
    </div>
  );
}
