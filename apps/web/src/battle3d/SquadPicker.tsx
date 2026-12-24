import { type Army, type BandView, troopWorth } from "@atlas/shared";
import { type ReactNode, useState } from "react";
import { faceOfBand } from "./band";
import type { Roster } from "./data";
import { Faces } from "./Faces";
import { Mini } from "./Mini";
import { filled, leftAtHome, mostSquads, type OwnSquad } from "./squads";

export const worthOf = (squads: readonly OwnSquad[], known: Roster): number =>
  squads.reduce((sum, s) => {
    const troop = known.troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/** Squads chosen out of the fighters who are at home. */
export function SquadPicker(p: {
  title: string;
  home: Army;
  /** Squads with a name; those at a battle cannot be chosen. */
  bands?: readonly BandView[];
  known: Roster;
  squads: OwnSquad[];
  most?: number;
  onSquads: (squads: OwnSquad[]) => void;
  /** What else can be changed together with the squads. */
  more?: ReactNode;
}) {
  const { home, known, squads, bands = [], most = mostSquads } = p;
  const [editing, setEditing] = useState(false);
  const left = leftAtHome(home, squads, bands);
  const faceOf = (id: string | undefined) => {
    const band = bands.find((b) => b.id === id);
    return band && faceOfBand(band);
  };
  const waiting = bands.filter((b) => b.battleId === null && !squads.some((s) => s.band === b.id));
  const add = (squad: OwnSquad) => squads.length < most && p.onSquads([...squads, squad]);
  return (
    <>
      <div className="fb-army-head">
        <h2>{p.title}</h2>
        <span>сила {Math.round(worthOf(squads, known))}</span>
        <button type="button" onClick={() => setEditing((e) => !e)}>
          {editing ? "Готово" : "Змінити"}
        </button>
      </div>
      {!editing && <Faces squads={squads} bands={bands} known={known} side="own" />}
      {editing && (
        <div className="fb-cards">
          {squads.map((s, k) => (
            <Mini
              key={s.band ?? `${s.troop}-${k}`}
              id={s.troop}
              known={known}
              count={s.count}
              band={faceOf(s.band)}
              mark="minus"
              onTap={() => p.onSquads(squads.filter((_, j) => j !== k))}
            />
          ))}
        </div>
      )}
      {editing && (
        <div className="fb-pool">
          {waiting.map((b) => {
            const squad = filled(b, left, known.troops);
            return (
              <Mini
                key={b.id}
                id={b.troop}
                known={known}
                count={squad.count}
                band={faceOfBand(b)}
                mark="plus"
                onTap={() => add(squad)}
              />
            );
          })}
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
                  onTap={() => add({ troop: id, count })}
                />
              );
            })}
        </div>
      )}
      {editing && p.more}
    </>
  );
}
