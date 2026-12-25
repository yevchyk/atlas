import { type PlayerNation, spellIds, spellsKnown, type TroopSources } from "@atlas/shared";
import { useState } from "react";
import { faces, wearFace } from "../map/face";
import { leaderRules, type Roster } from "./data";
import { Skills } from "./online/Skills";
import { portraitOf } from "./portraits";
import { nations } from "./words";
import "./battle3d.css";
import "./nations.css";

const about: Record<PlayerNation, { face: string; join: string; say: string }> = {
  volnytsia: {
    face: "kharakternyk",
    join: "За Вольницю",
    say: "Козаки, степова кіннота, відьми й мавки. Швидкі й уперті, чари на їхньому боці.",
  },
  kniazivstvo: {
    face: "voievodynia",
    join: "За Князівство",
    say: "Дружина зі списами, лучниці й важкі витязі. Стоять стіною і б'ють раз.",
  },
  zona: {
    face: "stalker",
    join: "За Зону",
    say: "Сталкери й звірі Пустки. Стріляють здалеку, а зграя доганяє.",
  },
};

/** Who leads the first battles of a nation, with what they can do at once. */
function captainOf(nation: PlayerNation) {
  const captain = leaderRules.captains[nation];
  if (!captain) return null;
  const { spells, next } = spellsKnown(captain.spells ?? spellIds, 1, leaderRules.spellsByLevel);
  return { name: captain.name, skills: { gift: captain.gift ?? null, spells, nextSpell: next } };
}

/** The first choice of a player: whose fighters will come to them. */
export function Nations(p: {
  known: Roster;
  from: TroopSources;
  busy?: boolean | undefined;
  /** The nation of a player who thinks of another one. */
  now?: PlayerNation | null;
  onPick: (nation: PlayerNation) => void;
}) {
  const [pick, setPick] = useState<PlayerNation>(p.now ?? "volnytsia");
  const captain = captainOf(pick);
  const [chosen, setChosen] = useState(false);
  const [face, setFace] = useState<string | null>(null);
  const own = faces[pick].filter((id) => portraitOf(id));
  const worn = face && own.includes(face) ? face : own[0];
  if (chosen) {
    return (
      <section className="nt nt-who">
        <h2>А ти хто?</h2>
        <p>Таким тебе видно на твоїй мапі, сили обличчя не додає. Здолаєш звіра, і зможеш узяти його вигляд.</p>
        {worn && <img src={portraitOf(worn) ?? ""} alt="" />}
        <div className="nt-faces" role="radiogroup" aria-label="Твоє обличчя">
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
              <img src={portraitOf(id) ?? ""} alt="" />
            </button>
          ))}
        </div>
        <div className="nt-go">
          <button
            type="button"
            className="fb-main"
            disabled={p.busy}
            onClick={() => {
              if (worn) wearFace(worn);
              p.onPick(pick);
            }}
          >
            Це я
          </button>
          <button type="button" className="fb-quiet" onClick={() => setChosen(false)}>
            Інша фракція
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="nt">
      <p>Чиї бійці прийдуть до тебе? Передумати можна, доки нічого не збудовано.</p>
      <div className="nt-list" role="radiogroup" aria-label="За кого ти">
        {(Object.keys(about) as PlayerNation[]).map((nation) => {
          const troops = p.from.dwellings
            .filter((d) => d.nation === nation)
            .flatMap((d) => d.fighters.map((f) => f.troop))
            .filter((id, i, all) => all.indexOf(id) === i && id !== about[nation].face);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a nation is chosen by its face, not by a dot
            <button
              key={nation}
              type="button"
              role="radio"
              aria-checked={nation === pick}
              className={`ui-framed ${nation === pick ? "on" : ""}`}
              onClick={() => setPick(nation)}
            >
              <img src={portraitOf(about[nation].face) ?? ""} alt="" />
              <span>
                <b>{nations[nation]}</b>
                <small>{about[nation].say}</small>
                <span className="nt-troops">
                  {troops.slice(0, 5).map((id) => {
                    const url = p.known.portraits[id];
                    return url && <img key={id} src={url} alt={p.known.troops[id]?.name ?? ""} />;
                  })}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {captain && (
        <div className="nt-lead">
          <p>
            Веде <b>{captain.name}</b>
          </p>
          <Skills of={captain.skills} level={1} />
        </div>
      )}
      <div className="nt-go">
        <button
          type="button"
          className="fb-main"
          disabled={p.busy}
          onClick={() => {
            if (pick === p.now) p.onPick(pick);
            else setChosen(true);
          }}
        >
          {pick === p.now ? "Лишитися" : about[pick].join}
        </button>
      </div>
    </section>
  );
}
