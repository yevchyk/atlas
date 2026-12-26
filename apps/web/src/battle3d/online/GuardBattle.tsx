import type { FieldBattleReply } from "@atlas/battle/field";
import type { PlayerNation } from "@atlas/shared";
import { useCallback } from "react";
import { tellWhere } from "../../location/report";
import { meetGuard } from "../../map/guards";
import { type Scene, sceneOf } from "../../ui/art";
import type { Roster } from "../data";
import { nations } from "../words";
import { Assault, type Target } from "./Assault";
import { server } from "./api";
import { Host } from "./Host";

/** The land of those who stand there; the city itself while nobody is seen. */
const Land = ({ of }: { of?: PlayerNation }) => {
  const scene: Scene = of ? `nation-${of}` : "camp";
  return <img src={sceneOf(scene) ?? ""} alt="" />;
};

/** «Варта»: somebody else's guard at a sight of the city, and the squads that come to change it. */
export function GuardBattle(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const look = useCallback(async (): Promise<Target> => {
    await tellWhere();
    const { name, guard, nation, call, foe, problem } = await server.sight(id);
    if (!problem) meetGuard(id, guard);
    if (!foe || !guard) {
      // Somebody has been faster, or an old link: there is nobody to fight.
      const none = guard ? `Тут уже ${nations[guard.nation]}.` : "Тут уже нікого немає.";
      return { name, worth: 0, format: "quick", problem: problem ?? `${none} Повернись на мапу.` };
    }
    const [first] = foe.squads;
    const kinds = new Map<string, number>();
    for (const { troop, count } of foe.squads) kinds.set(troop, (kinds.get(troop) ?? 0) + count);
    return {
      name,
      ...(call ? { hint: `«${call}»` } : {}),
      foeName: foe.name,
      worth: foe.worth,
      format: foe.format,
      problem,
      foes: [...kinds].map(([troop, count]) => ({ troop, count })),
      ...(first
        ? { art: <Host key={first.troop} id={first.troop} known={known} place={<Land of={guard.nation} />} /> }
        : {}),
      ...(Object.keys(foe.loot).length > 0 ? { loot: foe.loot } : {}),
      about: (
        <p className="fb-hint">
          Переможеш, і тут стане {nations[nation]}. Виб'єш третину, і варта ослабне: решту доб'ють сусіди.
        </p>
      ),
      cost: "Ніхто не гине: після бою всі встають і йдуть додому.",
    };
  }, [id, known]);
  return (
    <Assault
      known={known}
      art={<Land />}
      look={look}
      attack={async (attack) => {
        await tellWhere();
        return server.changeGuard(id, attack);
      }}
      verb="Змінити варту"
      onStarted={p.onStarted}
    />
  );
}
