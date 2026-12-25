import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback, useEffect, useState } from "react";
import { tellWhere } from "../../location/report";
import { sceneOf } from "../../ui/art";
import { kindsOf } from "../Bestiary";
import { firstPay, type Roster, wilds } from "../data";
import { LivingPicture } from "../living/LivingPicture";
import { largePortraitOf } from "../portraits";
import { Assault, type Target } from "./Assault";
import { server } from "./api";

const beasts = new Set(kindsOf(wilds).map((k) => k.troop));

/** Every kind once, however many squads of it there are. */
function kinds(squads: ReadonlyArray<{ troop: string; count: number }>) {
  const all = new Map<string, number>();
  for (const { troop, count } of squads) all.set(troop, (all.get(troop) ?? 0) + count);
  return [...all].map(([troop, count]) => ({ troop, count }));
}

/** The one whose lair it is, over the whole page, as alive as on its card. */
function Host({ id, known }: { id: string; known: Roster }) {
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    largePortraitOf(id)
      .then((url) => !gone && setLarge(url))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [id]);
  const url = large ?? known.portraits[id];
  return url ? <LivingPicture id={id} url={url} still={!large} /> : <Den />;
}

/** The mouth of a lair while nobody is seen yet: somebody looks out of it, and goes back into the dark. */
const Den = () => (
  <span className="ui-place">
    <img src={sceneOf("lair") ?? ""} alt="" />
    <i className="fb-eyes" />
  </span>
);

/** Who sits in a lair the player stands at. */
export function LairBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    await tellWhere();
    const [{ squads, face, ...lair }, { bestiary }] = await Promise.all([server.lair(id), server.army()]);
    const foes = kinds(squads);
    const news = foes.filter((f) => beasts.has(f.troop) && !bestiary[f.troop]?.won).length;
    return {
      ...lair,
      foes,
      art: <Host key={face} id={face} known={known} />,
      ...(news > 0 ? { more: { text: "за нових звірів", loot: firstPay(news) } } : {}),
    };
  }, [id, known]);
  return (
    <Assault
      known={known}
      art={<Den />}
      look={look}
      attack={async (attack) => {
        await tellWhere();
        return server.attackLair(id, attack);
      }}
      verb="Напасти"
      onStarted={p.onStarted}
    />
  );
}
