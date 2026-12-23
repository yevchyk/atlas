import type { Army, LeaderView } from "@atlas/shared";
import { troopWorth } from "@atlas/shared";
import { useState } from "react";
import { Mini } from "../BattleHall";
import type { Roster } from "../data";
import { leftAtHome, mostSquads, type OwnSquad } from "./squads";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
const isFree = (l: LeaderView) => l.battleId === null && l.outUntil === null;

/** Who leads: the wanted one while they are free, otherwise the most experienced of those who are. */
export function leaderFor(leaders: readonly LeaderView[], wanted: string | null): LeaderView | null {
  const free = leaders.filter(isFree);
  return free.find((l) => l.id === wanted) ?? free.sort((a, b) => b.level - a.level)[0] ?? null;
}

export const worthOf = (squads: readonly OwnSquad[], known: Roster): number =>
  squads.reduce((sum, s) => {
    const troop = known.troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/** The player's squads for a battle and the hero who leads them. */
export function OwnArmy(p: {
  home: Army;
  known: Roster;
  squads: OwnSquad[];
  onSquads: (squads: OwnSquad[]) => void;
  leaders: LeaderView[];
  leader: string | null;
  onLeader: (id: string) => void;
}) {
  const { home, known, squads } = p;
  const [editing, setEditing] = useState(false);
  const left = leftAtHome(home, squads);
  const leads = leaderFor(p.leaders, p.leader);
  return (
    <>
      <div className="fb-army-head">
        <h2>Твоє військо</h2>
        <span>сила {Math.round(worthOf(squads, known))}</span>
        <button type="button" onClick={() => setEditing((e) => !e)}>
          {editing ? "Готово" : "Змінити"}
        </button>
      </div>
      {squads.length === 0 && <p className="fb-hint">Удома нікого. Забери бійців із будівель у «Війську».</p>}
      <div className="fb-cards">
        {squads.map((s, k) => (
          <Mini
            // biome-ignore lint/suspicious/noArrayIndexKey: the same troop may stand in the list twice
            key={`${s.troop}-${k}`}
            id={s.troop}
            known={known}
            count={s.count}
            mark={editing ? "minus" : null}
            onTap={() => editing && p.onSquads(squads.filter((_, j) => j !== k))}
          />
        ))}
      </div>
      {editing && (
        <div className="fb-pool">
          {Object.entries(left)
            .filter(([id, n]) => n > 0 && known.troops[id])
            .map(([id, n]) => {
              const count = Math.min(n, known.troops[id]?.count ?? 1);
              return (
                <Mini
                  key={id}
                  id={id}
                  known={known}
                  count={count}
                  mark="plus"
                  onTap={() => squads.length < mostSquads && p.onSquads([...squads, { troop: id, count }])}
                />
              );
            })}
        </div>
      )}
      {p.leaders.length > 0 && (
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
      {!leads && squads.length > 0 && (
        <p className="fb-hint">Вільного героя немає. Загони битимуться без нього: менше наказів і жодних чарів.</p>
      )}
    </>
  );
}
