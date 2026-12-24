import { type Bestiary as Known, type TroopSources, terrainIds } from "@atlas/shared";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { terrains } from "./words";
import "./bestiary.css";

/** Everybody who lives on the map, each kind once, with the places where they are met. */
export function kindsOf(wilds: TroopSources["wilds"]): Array<{ troop: string; places: string[] }> {
  const places = new Map<string, string[]>();
  for (const t of terrainIds) {
    for (const { troop } of wilds.byTerrain[t] ?? []) places.set(troop, [...(places.get(troop) ?? []), terrains[t]]);
  }
  return [...places].map(([troop, list]) => ({ troop, places: list }));
}

/**
 * The bestiary fills by itself: whoever has not been met yet is a shape in the fog, with a word on where to look.
 * Without `met` (the Lab) everybody is known.
 */
export function Bestiary(p: {
  known: Roster;
  wilds: TroopSources["wilds"];
  met?: Known | undefined;
  onOpen: (id: string, among: readonly string[]) => void;
}) {
  const kinds = kindsOf(p.wilds).filter((k) => p.known.troops[k.troop]);
  const isMet = (troop: string) => !p.met || Boolean(p.met[troop]);
  const met = kinds.filter((k) => isMet(k.troop)).map((k) => k.troop);
  return (
    <section className="fb-bestiary">
      <header>
        <b>
          {met.length} з {kinds.length}
        </b>
        <span className="fb-bar">
          <i style={{ width: `${(100 * met.length) / Math.max(1, kinds.length)}%` }} />
        </span>
      </header>
      <ul>
        {kinds.map(({ troop, places }) => {
          const about = p.known.troops[troop];
          const url = p.known.portraits[troop];
          const note = p.met?.[troop];
          if (!isMet(troop)) {
            return (
              <li key={troop} className="fb-card unmet">
                {url && <img src={url} alt="" loading="lazy" />}
                <strong>?</strong>
                <span className="fb-card-foot">
                  <small>{places.slice(0, 2).join(", ")}</small>
                </span>
              </li>
            );
          }
          return (
            <li key={troop}>
              <button type="button" className="fb-card" onClick={() => p.onOpen(troop, met)}>
                {url && <img src={url} alt="" loading="lazy" />}
                {note && note.won > 0 && (
                  <span className="fb-card-class" title={`Перемог: ${note.won}`}>
                    <Icon name="star" size={14} />
                  </span>
                )}
                <span className="fb-card-foot">
                  <b>{about?.name}</b>
                  <small>{note && note.felled > 0 ? `здолано ${note.felled}` : places.slice(0, 2).join(", ")}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
