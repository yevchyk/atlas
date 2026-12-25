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
      foeName: walls > 0 ? "Залога за мурами" : "Залога",
      hint: `Володіє ${owner}. Візьмеш замок і забереш частину того, що в ньому лежить.`,
      about: (
        <ul className="as-walls">
          <li>
            <Icon name="fence" size={26} />
            <b>{walls}</b> стін
          </li>
          <li>
            <Icon name="archer-tower" size={26} />
            <b>{towers}</b> веж і гармат
          </li>
          <li>
            Облога коштує <Toll of={cost} />
          </li>
        </ul>
      ),
    };
  }, [id]);
  return (
    <Assault
      known={known}
      art={<img src={sceneOf("siege") ?? ""} alt="" />}
      look={look}
      attack={(attack) => server.besiege(id, attack)}
      verb="Почати облогу"
      onStarted={p.onStarted}
    />
  );
}
