import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import type { Roster } from "../data";
import { buildingOf } from "../portraits";
import { Assault, lengths, type Target } from "./Assault";
import { server } from "./api";

/** Somebody's castle as a scout sees it, and the army that goes to its walls. */
export function CastleSiege(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    const { owner, walls, towers, cost, format, ...castle } = await server.castle(id);
    return {
      ...castle,
      name: `Замок · ${owner}`,
      art: <img src={sceneOf("siege") ?? buildingOf("hrydnytsia") ?? ""} alt="" />,
      about: (
        <>
          <dl className="fb-spoils">
            <div>
              <dt>Стіни</dt>
              <dd>{walls === 0 ? "немає" : `${walls} ланок`}</dd>
            </div>
            <div>
              <dt>Вежі й гармати</dt>
              <dd>{towers === 0 ? "немає" : towers}</dd>
            </div>
            <div>
              <dt>Ціна облоги</dt>
              <dd>
                <Price of={cost} />
              </dd>
            </div>
          </dl>
          <p className="fb-hint">
            Облога триває {lengths[format]}. Візьмеш замок і забереш частину того, що в ньому лежить; сам замок лишиться
            господареві.
          </p>
        </>
      ),
    };
  }, [id]);
  return (
    <Assault
      known={known}
      look={look}
      attack={(attack) => server.besiege(id, attack)}
      verb="Почати облогу"
      onStarted={p.onStarted}
    />
  );
}
