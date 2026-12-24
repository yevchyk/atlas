import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import { Price } from "../../ui/Resource";
import type { Roster } from "../data";
import { Mini } from "../Mini";
import { portraitOf } from "../portraits";
import { Painting } from "../Result";
import { Assault, lengths, type Target } from "./Assault";
import { server } from "./api";

/** Who sits in a lair the player stands at. */
export function LairBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    const lair = await server.lair(id);
    return {
      ...lair,
      art: <Painting id={[...lair.squads].reverse().find((s) => portraitOf(s.troop))?.troop ?? "wolf"} />,
      about: (
        <>
          <div className="fb-cards">
            {lair.squads.map((s, i) => (
              <Mini
                // biome-ignore lint/suspicious/noArrayIndexKey: the same beasts may stand in the list twice
                key={`${s.troop}-${i}`}
                id={s.troop}
                known={known}
                count={s.count}
                mark={null}
                onTap={() => undefined}
              />
            ))}
          </div>
          <dl className="fb-spoils">
            <div>
              <dt>Здобич</dt>
              <dd>
                <Price of={lair.loot} />
              </dd>
            </div>
          </dl>
          <p className="fb-hint">
            Битва {lengths[lair.format]} на справжніх вулицях довкола лігва. Далі можеш іти собі: загони б'ються без
            тебе.
          </p>
        </>
      ),
    };
  }, [id, known]);
  return (
    <Assault
      known={known}
      look={look}
      attack={(attack) => server.attackLair(id, attack)}
      verb="Напасти"
      onStarted={p.onStarted}
    />
  );
}
