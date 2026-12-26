import { type BandView, troopWorth } from "@atlas/shared";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { sound } from "../sound/player";
import { signOf } from "../ui/art";
import { many } from "../ui/words";
import { faceOfBand, Stripes } from "./band";
import type { Roster } from "./data";
import { type March, type OwnSquad, places } from "./squads";
import "./battle3d.css";
import "./march.css";

export const worthOf = (squads: readonly OwnSquad[], known: Roster): number =>
  squads.reduce((sum, s) => {
    const troop = known.troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/** The army is asked about again and again: while it is the same, its squads stay the same too. */
function useSame<T>(fresh: T): T {
  const kept = useRef(fresh);
  if (JSON.stringify(kept.current) !== JSON.stringify(fresh)) kept.current = fresh;
  return kept.current;
}

/**
 * The squads of a hero and below them those who may be handed over for this battle. Those with a tick go; a touch
 * leaves one at home or calls it.
 */
export function SquadPicker(p: {
  title: string;
  /** What a touch does, until the first one. */
  say: string;
  march: March;
  /** Whose the squads of the second row are. */
  lentTitle: ReactNode;
  /** Squads with a name, to tell who they are. */
  bands: readonly BandView[];
  known: Roster;
  squads: readonly OwnSquad[];
  onSquads: (squads: OwnSquad[]) => void;
}) {
  const { known, squads, bands } = p;
  const { own, lent, most } = useSame(p.march);
  const seats = useMemo(() => places([...own, ...lent], squads), [own, lent, squads]);
  /** Whom the player has touched last: the line under the squads tells who they are. */
  const [touched, setTouched] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const about = seats.find((s) => s.key === touched);
  const bandOf = (s: OwnSquad) => bands.find((b) => b.id === s.band);
  const turn = (key: string, on: boolean) => {
    setTouched(key);
    setFull(!on && squads.length >= most);
    if (!on && squads.length >= most) return;
    sound.play("tap");
    p.onSquads(seats.filter((s) => (s.key === key ? !on : s.on)).map((s) => s.squad));
  };
  const troop = about && known.troops[about.squad.troop];
  const band = about && bandOf(about.squad);
  const row = (list: typeof seats) => (
    <ul>
      {list.map(({ key, squad, on }) => {
        const named = bandOf(squad);
        const name = named?.name ?? known.troops[squad.troop]?.name;
        const url = known.portraits[squad.troop];
        return (
          <li key={key}>
            <button
              type="button"
              className={on ? "on" : ""}
              aria-pressed={on}
              aria-label={`${name}, ${squad.count}`}
              onClick={() => turn(key, on)}
            >
              {url && <img src={url} alt="" draggable={false} />}
              {on && <img className="mr-tick" src={signOf("tick") ?? ""} alt="" />}
              {named && <Stripes rank={faceOfBand(named).rank} />}
              <b>{squad.count}</b>
            </button>
          </li>
        );
      })}
    </ul>
  );
  const [mine, others] = [seats.slice(0, own.length), seats.slice(own.length)];
  return (
    <section className="mr">
      <div>
        <h2>{p.title}</h2>
        <span>
          {squads.length} із {many(most, ["місця", "місць", "місць"])}
        </span>
      </div>
      {mine.length > 0 && row(mine)}
      {others.length > 0 && (
        <>
          {mine.length > 0 && <h3>{p.lentTitle}</h3>}
          {row(others)}
        </>
      )}
      <p aria-live="polite">
        {full ? (
          `Усі місця зайняті: ${most}. Спершу лиши когось удома`
        ) : about && troop ? (
          <>
            <b>{band?.name ?? troop.name}</b>
            {band && `, ${troop.name.toLowerCase()}`}, сила {Math.round(troopWorth(troop, about.squad.count))}
          </>
        ) : (
          p.say
        )}
      </p>
    </section>
  );
}
