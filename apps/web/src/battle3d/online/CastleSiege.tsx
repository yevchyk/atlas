import { type CastlePreview, type FieldBattleReply, mayCome, type SideWay } from "@atlas/battle/field";
import type { CastleSide, WalletChanges } from "@atlas/shared";
import { useCallback, useState } from "react";
import { useWallet } from "../../economy/wallet";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import { sideNames } from "../castle/sides";
import { fortRules, type Roster } from "../data";
import { Icon } from "../icons";
import { Assault, type Target } from "./Assault";
import { server } from "./api";

/** The price of a siege; what the player has too little of is marked. */
function Toll({ of }: { of: WalletChanges }) {
  return <Price of={of} purse={useWallet()} />;
}

type Side = CastlePreview["sides"][number];

const closed = (way: SideWay) => way === "river" || way === "houses";
/** What waits at a side, in a word. */
const wordOf = ({ way, walls, gates }: Side): string =>
  way === "houses"
    ? "забудова"
    : way !== "land"
      ? way === "bridge"
        ? "міст"
        : "вода"
      : walls + gates > 0
        ? "мур"
        : "відкрито";

const about: Partial<Record<SideWay, string>> = {
  bridge: "Звідси шлях один: через міст.",
  water: "Через воду дістануться ті, хто летить або плаває. Решта б'є зі свого берега, а тарани сюди не йдуть.",
};

/** From where to begin: what a side is like, and what stands there. */
export function Sides(p: { castle: CastlePreview; at: Side; onSide: (side: CastleSide) => void }) {
  const { castle, at } = p;
  return (
    <div className="as-sides">
      <h2>Звідки почати</h2>
      <div className="fb-segment" role="radiogroup" aria-label="Звідки почати облогу">
        {castle.sides.map((s) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
          <button
            key={s.side}
            type="button"
            role="radio"
            aria-checked={s === at}
            className={s === at ? "on" : ""}
            disabled={closed(s.way)}
            onClick={() => p.onSide(s.side)}
          >
            {sideNames[s.side]}
            <small>{wordOf(s)}</small>
          </button>
        ))}
      </div>
      {about[at.way] && <p>{about[at.way]}</p>}
      <ul className="as-walls">
        <li>
          <Icon name="fence" size={26} />
          <b>{at.walls + at.gates}</b> стін
        </li>
        <li>
          <Icon name="archer-tower" size={26} />
          <b>{at.towers}</b> веж і гармат
        </li>
        {at.moats > 0 && (
          <li>
            <Icon name="moat" size={26} />
            <b>{at.moats}</b> рів
          </li>
        )}
        <li>
          Облога коштує <Toll of={castle.cost} />
        </li>
      </ul>
    </div>
  );
}

/** Somebody's castle as a scout sees it, and the army that goes to its walls from the side the player has chosen. */
export function CastleSiege(p: { id: string; known: Roster; onStarted: (reply: FieldBattleReply) => Promise<void> }) {
  const { id, known } = p;
  const [castle, setCastle] = useState<CastlePreview | null>(null);
  const [side, setSide] = useState<CastleSide | null>(null);
  const look = useCallback(async (): Promise<Target> => {
    const seen = await server.castle(id);
    setCastle(seen);
    const { owner, walls, worth, format, problem } = seen;
    return {
      ...{ worth, format, problem },
      name: "Замок",
      foeName: walls > 0 ? "Залога за мурами" : "Залога",
      hint: `Володіє ${owner}. Візьмеш замок і забереш частину того, що в ньому лежить.`,
    };
  }, [id]);
  const at = castle?.sides.find((s) => s.side === (side ?? castle.side));
  return (
    <Assault
      known={known}
      art={<img src={sceneOf("siege") ?? ""} alt="" />}
      look={look}
      seen={(squads) => {
        if (!castle || !at) return {};
        const able = squads.length === 0 || mayCome(at.way, squads, known.troops, fortRules);
        const few = `Через воду треба, щоб летіло або плавало щонайменше ${fortRules.siege.crossShare} % загонів.`;
        return {
          worth: at.worth,
          about: <Sides castle={castle} at={at} onSide={setSide} />,
          problem: castle.problem ?? (able ? null : few),
        };
      }}
      attack={(attack) => server.besiege(id, { ...attack, ...(at ? { side: at.side } : {}) })}
      verb="Почати облогу"
      onStarted={p.onStarted}
    />
  );
}
