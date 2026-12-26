import type { Gift, PlayerNation } from "@atlas/shared";
import { useRef, useState } from "react";
import { faces, wearFace } from "../map/face";
import { sceneOf } from "../ui/art";
import { Ring } from "../ui/Ring";
import { Tabs } from "../ui/Tabs";
import { leaderRules, type Roster } from "./data";
import { Icon } from "./icons";
import { Host } from "./online/Host";
import { giftBy } from "./online/Skills";
import { portraitOf } from "./portraits";
import { nations } from "./words";
import "./battle3d.css";
import "./nations.css";

const about: Record<PlayerNation, { join: string; say: string }> = {
  volnytsia: { join: "За Вольницю", say: "Б'ють з наскоку й чаклують." },
  kniazivstvo: { join: "За Князівство", say: "Тримають стрій і б'ють списами." },
  zona: { join: "За Зону", say: "Стріляють здалеку, добивають зграєю." },
};
const all = Object.keys(about) as PlayerNation[];
const names = Object.fromEntries(all.map((id) => [id, nations[id]])) as Record<PlayerNation, string>;
/** A finger must go this far across the painting to turn to the next side, pixels. */
const SWIPE = 48;
/** So many faces stand in one row; the rest wait in the diary. */
const ROW = 5;

/** What a gift is about, as a sign. */
const signOfGift = (g: Gift): string =>
  g.spell ?? ({ tougher: "defense", faster: "speed", mending: "life" } as Record<string, string>)[g.kind] ?? "power";

/** The first choice of a player, made by heart and not by percents: whose fighters will come to them, and whose face they wear on the map. */
export function Nations(p: {
  known: Roster;
  busy?: boolean | undefined;
  /** The nation of a player who thinks of another one. */
  now?: PlayerNation | null;
  onPick: (nation: PlayerNation) => void;
}) {
  const [pick, setPick] = useState<PlayerNation>(p.now ?? "volnytsia");
  const [face, setFace] = useState<string | null>(null);
  const from = useRef<number | null>(null);
  const captain = leaderRules.captains[pick];
  const gift = giftBy(captain?.gift);
  const own = faces[pick].filter((id) => portraitOf(id)).slice(0, ROW);
  /** Touched by the player: whoever has not chosen wears the first one. */
  const touched = face && own.includes(face) ? face : null;
  const worn = touched ?? own[0];
  const turn = (by: number) => setPick(all[(all.indexOf(pick) + by + all.length) % all.length] as PlayerNation);
  return (
    <>
      <Tabs label="За кого ти" tabs={names} at={pick} onGo={setPick} />
      <div className="ui-scene nt-art">
        {all.map((nation) => (
          <img key={nation} src={sceneOf(`nation-${nation}`) ?? ""} alt="" className={nation === pick ? "on" : ""} />
        ))}
        {/* The face that has just been touched, as large as life. */}
        {touched && <Host key={touched} id={touched} known={p.known} place={null} />}
      </div>
      <div
        className="fb-hall-body nt"
        onPointerDown={(e) => {
          from.current = e.clientX;
        }}
        onPointerUp={(e) => {
          const went = from.current === null ? 0 : e.clientX - from.current;
          from.current = null;
          if (Math.abs(went) > SWIPE) turn(went < 0 ? 1 : -1);
        }}
      >
        <div key={pick} className="nt-name">
          <h2>{names[pick]}</h2>
          {captain && !touched && <p className="nt-lead">Веде {captain.name}</p>}
          <p>{about[pick].say}</p>
        </div>
        <div className="ui-panel nt-panel">
          {gift && (
            <p key={pick} className="nt-gift">
              <Icon name={signOfGift(gift)} size={40} />
              <b>{gift.name}</b>
              <span>{gift.about.replace(" на {n}%", "")}</span>
            </p>
          )}
          <h3>Твоє обличчя на мапі: {worn && p.known.troops[worn]?.name}</h3>
          <div className="nt-faces" role="radiogroup" aria-label="Твоє обличчя на мапі">
            {own.map((id) => (
              // biome-ignore lint/a11y/useSemanticElements: a face is chosen by its picture, not by a dot
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={id === worn}
                aria-label={p.known.troops[id]?.name}
                className={id === worn ? "on" : undefined}
                onClick={() => setFace(id)}
              >
                <Ring url={portraitOf(id)} side={id === worn ? "own" : "place"} />
              </button>
            ))}
          </div>
          <p className="nt-say">Сили обличчя не додає. Передумати можна, доки нічого не збудовано.</p>
          <button
            type="button"
            className="fb-main"
            disabled={p.busy}
            onClick={() => {
              if (worn) wearFace(worn);
              p.onPick(pick);
            }}
          >
            {pick === p.now ? "Лишитися" : about[pick].join}
          </button>
        </div>
      </div>
    </>
  );
}
