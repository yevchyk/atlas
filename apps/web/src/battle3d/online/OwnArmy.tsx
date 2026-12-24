import type { Army, BandView, LeaderView } from "@atlas/shared";
import type { Roster } from "../data";
import { SquadPicker } from "../SquadPicker";
import type { OwnSquad } from "../squads";
import { Skills } from "./Skills";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
const isFree = (l: LeaderView) => l.battleId === null && l.outUntil === null;

/** Who leads: the wanted one while they are free, otherwise the most experienced of those who are. */
export function leaderFor(leaders: readonly LeaderView[], wanted: string | null): LeaderView | null {
  const free = leaders.filter(isFree);
  return free.find((l) => l.id === wanted) ?? free.sort((a, b) => b.level - a.level)[0] ?? null;
}

/** The player's squads for a battle and the hero who leads them. */
export function OwnArmy(p: {
  home: Army;
  bands: readonly BandView[];
  known: Roster;
  squads: OwnSquad[];
  onSquads: (squads: OwnSquad[]) => void;
  leaders: LeaderView[];
  leader: string | null;
  onLeader: (id: string) => void;
}) {
  const { known, squads } = p;
  const leads = leaderFor(p.leaders, p.leader);
  const choice = (
    <>
      {/* One free leader is no choice. */}
      {(p.leaders.length > 1 || !leads) && p.leaders.length > 0 && (
        <div className="fb-leaders" role="radiogroup" aria-label="Хто веде">
          {p.leaders.map((l) => {
            const url = known.portraits[l.model];
            return (
              // biome-ignore lint/a11y/useSemanticElements: a leader is chosen by the face, not by a dot
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={l.id === leads?.id}
                className={l.id === leads?.id ? "on" : ""}
                disabled={!isFree(l)}
                onClick={() => p.onLeader(l.id)}
              >
                {url ? <img src={url} alt="" /> : <span />}
                <span>
                  <b>{l.name}</b>
                  <small>
                    {l.battleId
                      ? "веде іншу битву"
                      : l.outUntil
                        ? `оговтається о ${clock(l.outUntil)}`
                        : `рівень ${l.level}`}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {leads && <Skills of={leads} level={leads.level} />}
    </>
  );
  return (
    <>
      <SquadPicker
        title="Твоє військо"
        home={p.home}
        bands={p.bands}
        known={known}
        squads={squads}
        onSquads={p.onSquads}
        more={choice}
      />
      {squads.length === 0 && <p className="fb-hint">Удома нікого. Забери бійців із будівель у «Війську».</p>}
      {leads && squads.length > 0 && (
        <p className="fb-hint">
          Веде {leads.name}, рівень {leads.level}.
        </p>
      )}
      {!leads && squads.length > 0 && (
        <p className="fb-hint">Вільного героя немає. Загони битимуться без нього: менше наказів і жодних чарів.</p>
      )}
    </>
  );
}
