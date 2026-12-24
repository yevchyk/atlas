import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import { tellWhere } from "../../location/report";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import type { Roster } from "../data";
import { Faces } from "../Faces";
import { Assault, type Target } from "./Assault";
import { server } from "./api";

/** Who sits in a lair the player stands at. */
export function LairBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    await tellWhere();
    const lair = await server.lair(id);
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
