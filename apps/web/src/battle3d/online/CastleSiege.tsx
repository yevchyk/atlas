import type { FieldBattleReply } from "@atlas/battle/field";
import type { WalletChanges } from "@atlas/shared";
import { useCallback } from "react";
import { useWallet } from "../../economy/wallet";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import type { Roster } from "../data";
import { Icon } from "../icons";
import { Assault, type Target } from "./Assault";
import { server } from "./api";

/** The price of a siege; what the player has too little of is marked. */
function Toll({ of }: { of: WalletChanges }) {
  return <Price of={of} purse={useWallet()} />;
}

/** Somebody's castle as a scout sees it, and the army that goes to its walls. */
export function CastleSiege(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    const { owner, walls, towers, cost, ...castle } = await server.castle(id);
    return {
      ...castle,
      name: "Замок",
      owner,
      about: (
        <>
          <dl className="fb-spoils big">
            <div>
              <dt>
                <Icon name="fence" size={26} />
                Стіни
              </dt>
              <dd>{walls === 0 ? "немає" : walls}</dd>
            </div>
            <div>
              <dt>
                <Icon name="archer-tower" size={26} />
                Вежі й гармати
              </dt>
              <dd>{towers === 0 ? "немає" : towers}</dd>
            </div>
            <div>
              <dt>Ціна облоги</dt>
              <dd>
                <Toll of={cost} />
              </dd>
            </div>
          </dl>
        </>
      ),
    };
  }, [id]);
  return (
    <Assault
      known={known}
      art={<img src={sceneOf("siege") ?? ""} alt="" />}
      look={look}
      attack={(attack) => server.besiege(id, attack)}
      hint="Візьмеш замок і забереш частину того, що в ньому лежить."
      verb="Почати облогу"
      onStarted={p.onStarted}
    />
  );
}
