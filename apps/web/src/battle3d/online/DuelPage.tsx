import type { FieldBattleReply } from "@atlas/battle/field";
import { useCallback } from "react";
import { sceneOf } from "../../ui/art";
import type { Roster } from "../data";
import { Assault, type Target } from "./Assault";
import { server } from "./api";
import { Host } from "./Host";
import { scoreInWords } from "./score";

const Yard = () => <img src={sceneOf("castle") ?? ""} alt="" />;

/** «Герць»: whom a neighbour sends out to meet a guest, and the guest's own squads. */
export function DuelPage(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    const { owner, foes, even, loot, score, format } = await server.duel(id);
    const [first] = foes;
    return {
      name: `Герць: ${owner}`,
      hint: ["Виходять порівну: скільки сили в тебе, стільки й навпроти.", scoreInWords(score)]
        .filter(Boolean)
        .join(" "),
      foeName: owner,
      worth: (own) => (own * even) / 100,
      format,
      problem: null,
      foes: foes.map((troop) => ({ troop })),
      ...(first ? { art: <Host key={first} id={first} known={known} place={<Yard />} /> } : {}),
      ...(Object.keys(loot).length > 0 ? { loot } : {}),
      cost: "Ніхто не гине: після бою всі встають і йдуть додому.",
    };
  }, [id, known]);
  return (
    <Assault
      known={known}
      art={<Yard />}
      look={look}
      attack={(attack) => server.challenge(id, attack)}
      verb="На герць!"
      onStarted={p.onStarted}
    />
  );
}
