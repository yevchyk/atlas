import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import type { Roster } from "../data";
import { Mini } from "../Mini";
import { priceText } from "../words";
import { Assault, lengths, type Target } from "./Assault";
import { server } from "./api";

/** Who sits in a lair the player stands at. */
export function LairBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    const lair = await server.lair(id);
    return {
      ...lair,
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
          <p className="fb-hint">
            Битва {lengths[lair.format]} на справжніх вулицях довкола лігва. Далі можеш іти собі: загони б'ються без
            тебе. Здобич: {priceText(lair.loot)}.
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
