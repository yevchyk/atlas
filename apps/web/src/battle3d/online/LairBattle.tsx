import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import { tellWhere } from "../../location/report";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import { kindsOf } from "../Bestiary";
import { firstPay, type Roster, wilds } from "../data";
import { Faces } from "../Faces";
import { Assault, type Target } from "./Assault";
import { server } from "./api";

const beasts = new Set(kindsOf(wilds).map((k) => k.troop));

/** Who sits in a lair the player stands at. */
export function LairBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    await tellWhere();
    const [lair, { bestiary }] = await Promise.all([server.lair(id), server.army()]);
    const news = new Set(lair.squads.map((s) => s.troop).filter((t) => beasts.has(t) && !bestiary[t]?.won));
    return {
      ...lair,
      about: (
        <>
          <Faces squads={lair.squads} known={known} side="foe" />
          <p className="fb-hint">{lair.hint}</p>
          <dl className="fb-spoils">
            <div>
              <dt>Здобич</dt>
              <dd>
                <Price of={lair.loot} />
              </dd>
            </div>
            {news.size > 0 && (
              <div>
                <dt>За нових звірів</dt>
                <dd>
                  <Price of={firstPay(news.size)} />
                </dd>
              </div>
            )}
          </dl>
        </>
      ),
    };
  }, [id, known]);
  return (
    <Assault
      known={known}
      art={
        <span className="ui-place">
          <img src={sceneOf("lair") ?? ""} alt="" />
          <i className="fb-eyes" />
        </span>
      }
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
