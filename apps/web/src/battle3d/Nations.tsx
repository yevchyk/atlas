import type { PlayerNation, TroopSources } from "@atlas/shared";
import { useState } from "react";
import type { Roster } from "./data";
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

/** The first choice of a player: whose fighters will come to them. */
export function Nations(p: {
  known: Roster;
  from: TroopSources;
  busy?: boolean | undefined;
  onPick: (nation: PlayerNation) => void;
}) {
  const [pick, setPick] = useState<PlayerNation>("volnytsia");
  return (
    <section className="nt">
      <p>Вони дадуть перше військо й свої будівлі. Передумати можна, доки нічого не збудовано.</p>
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
      <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onPick(pick)}>
        {about[pick].join}
      </button>
    </section>
  );
}
