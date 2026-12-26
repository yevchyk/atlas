import type { FieldView, Squad } from "@atlas/battle/field";
import { useEffect, useState } from "react";
import { bossOf } from "./boss";
import type { Roster } from "./data";
import { largePortraitOf } from "./portraits";

/** The small picture at once, the large one when it has come. */
function useFace(squad: Squad | undefined, roster: Roster, beast = false): string | undefined {
  const led = !beast && roster.portraits[squad?.hero?.model ?? ""];
  const id = squad && (led ? squad.hero?.model : squad.troop);
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    if (id) void largePortraitOf(id).then((url) => !gone && setLarge(url));
    return () => {
      gone = true;
    };
  }, [id]);
  return large ?? (id ? roster.portraits[id] : undefined);
}

/** The curtain while the city is being built: who meets whom. */
export function Opening(p: {
  view: FieldView;
  side: Squad["side"];
  roster: Roster;
  name: string;
  /** What the enemy is called. */
  foes: string;
  about: string;
  /** 0..1 */
  share: number;
  doing: string;
}) {
  const [mine, theirs] = [true, false].map((own) => p.view.squads.filter((s) => (s.side === p.side) === own));
  const own = useFace(mine?.find((s) => s.hero) ?? mine?.[0], p.roster);
  const boss = bossOf(theirs ?? [], p.roster.troops, p.foes);
  const foe = useFace(boss, p.roster, !boss?.hero);
  return (
    <div className="fb-opening">
      {foe && <img className="foe" src={foe} alt="" />}
      {own && <img className="own" src={own} alt="" />}
      <div>
        <h2>{p.name}</h2>
        <p>{p.about}</p>
        <div className="fb-bar" role="progressbar" aria-label={p.doing} aria-valuenow={Math.round(p.share * 100)}>
          <i style={{ width: `${Math.round(p.share * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}
