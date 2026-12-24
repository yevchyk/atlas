import { type PlayerNation, spellIds, spellsKnown, type TroopSources } from "@atlas/shared";
import { useState } from "react";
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
        <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onPick(pick)}>
          {pick === p.now ? "Лишитися" : about[pick].join}
        </button>
      </div>
    </section>
  );
}
