import type { FieldScenario } from "@atlas/shared";
import { bossOf } from "./boss";
import type { Roster } from "./data";
import "./table.css";

/** Who meets whom: the leader of the player's side and the most dangerous squad of the other. */
export function facesOf(s: FieldScenario, known: Roster): [string | undefined, string | undefined] {
  const mine = s[s.player].squads;
  const { squads: theirs, name } = s[s.player === "attacker" ? "defender" : "attacker"];
  const url = (q: (typeof mine)[number] | undefined) => q && known.portraits[q.hero?.model ?? q.troop];
  return [url(mine.find((q) => q.hero) ?? mine[0]), url(bossOf(theirs, known.troops, name))];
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
