import type { Army, BandView, LeaderView } from "@atlas/shared";
import { useState } from "react";
import { Ring } from "../../ui/Ring";
import { clock } from "../../ui/words";
import type { Roster } from "../data";
import { SquadPicker } from "../SquadPicker";
import type { OwnSquad } from "../squads";
import { giftBy, Skills } from "./Skills";

const isFree = (l: LeaderView) => l.battleId === null && l.outUntil === null;

/** Who leads: the wanted one while they are free, otherwise the most experienced of those who are. */
export function leaderFor(leaders: readonly LeaderView[], wanted: string | null): LeaderView | null {
  const free = leaders.filter(isFree);
  return free.find((l) => l.id === wanted) ?? free.sort((a, b) => b.level - a.level)[0] ?? null;
}

/** Said where the odds are weighed: without a hero a battle is another one, and when there will be a hero again. */
export function NoLeader({ leaders }: { leaders: readonly LeaderView[] }) {
  const back = leaders
    .flatMap((l) => (l.battleId === null && l.outUntil ? [l.outUntil] : []))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return (
    <p className="mr-alone" role="note">
      <b>Без героя:</b> жодних чарів і менше наказів.{back && ` Герой оговтається о ${clock(back)}.`}
    </p>
  );
}

/** The player's squads for a battle and the hero who leads them. */
export function OwnArmy(p: {
  home: Army;
  bands: readonly BandView[];
  known: Roster;
  squads: readonly OwnSquad[];
  onSquads: (squads: OwnSquad[]) => void;
  leaders: LeaderView[];
  leader: string | null;
  onLeader: (id: string) => void;
}) {
  const { known } = p;
  const leads = leaderFor(p.leaders, p.leader);
  const others = p.leaders.filter((l) => isFree(l) && l.id !== leads?.id).slice(0, 3);
  const [open, setOpen] = useState(false);
  const nobody = p.bands.every((b) => b.battleId !== null) && Object.values(p.home).every((n) => n === 0);
  if (nobody) return <p className="fb-hint">Удома нікого. Забери бійців із будівель у «Війську».</p>;
  return (
    <>
      <SquadPicker
        title="У похід"
        say="Торкнись загону, щоб узяти його чи лишити вдома"
        home={p.home}
        bands={p.bands}
        known={known}
        squads={p.squads}
        onSquads={p.onSquads}
      />
      {leads ? (
        <button type="button" className="mr-lead" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ring url={known.portraits[leads.model]} side="own" />
          <span>
            <b>{leads.name}</b>
            <small>
              веде, рівень {leads.level}
              {giftBy(leads.gift) && `, ${giftBy(leads.gift)?.name.toLowerCase()}`}
            </small>
          </span>
          {others.length > 0 && (
            <span className="mr-others">
              <span className="ui-unseen">Можуть вести й інші: {others.map((l) => l.name).join(", ")}</span>
              {others.map((l) => (
                <Ring key={l.id} url={known.portraits[l.model]} side="own" />
              ))}
            </span>
          )}
          <i aria-hidden="true" />
        </button>
      ) : null}
      {open && leads && (
        <div className="mr-leaders">
          <Skills of={leads} level={leads.level} />
          {/* One free leader is no choice. */}
          {p.leaders.length > 1 && (
            <div className="fb-leaders" role="radiogroup" aria-label="Хто веде">
              {p.leaders.map((l) => {
                const url = known.portraits[l.model];
                return (
                  // biome-ignore lint/a11y/useSemanticElements: a leader is chosen by the face, not by a dot
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={l.id === leads.id}
                    className={l.id === leads.id ? "on" : ""}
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
        </div>
      )}
    </>
  );
}
