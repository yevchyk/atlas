import { type Army, troopWorth } from "@atlas/shared";
import { useState } from "react";
import type { Roster } from "./data";
import { Mini } from "./Mini";
import { leftAtHome, mostSquads, type OwnSquad } from "./squads";

export const worthOf = (squads: readonly OwnSquad[], known: Roster): number =>
  squads.reduce((sum, s) => {
    const troop = known.troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/** Squads chosen out of the fighters who are at home. */
export function SquadPicker(p: {
  title: string;
  home: Army;
  known: Roster;
  squads: OwnSquad[];
  most?: number;
  onSquads: (squads: OwnSquad[]) => void;
}) {
  const { home, known, squads, most = mostSquads } = p;
  const [editing, setEditing] = useState(false);
  const left = leftAtHome(home, squads);
  return (
    <>
      <div className="fb-army-head">
        <h2>{p.title}</h2>
        <span>сила {Math.round(worthOf(squads, known))}</span>
        <button type="button" onClick={() => setEditing((e) => !e)}>
          {editing ? "Готово" : "Змінити"}
        </button>
      </div>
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
                  onTap={() => squads.length < most && p.onSquads([...squads, { troop: id, count }])}
                />
              );
            })}
        </div>
      )}
    </>
  );
}
