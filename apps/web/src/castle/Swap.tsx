import type { DwellingView, TroopSources } from "@atlas/shared";
import type { Roster } from "../battle3d/data";
import { Levels } from "../ui/Levels";
import { Sheet } from "../ui/Sheet";
import { Facade } from "./Facade";
import type { YardHouse } from "./yard";
import "./ledger.css";

/** All places are taken: one of the houses that stand leaves its place for the chosen one. */
export function Swap(p: {
  house: YardHouse;
  dwellings: readonly DwellingView[];
  from: TroopSources;
  known: Roster;
  busy?: boolean | undefined;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const stand = p.dwellings.filter((d) => d.level > 0 && !d.archived);
  return (
    <Sheet title={`${p.house.name}: замість кого?`} onClose={p.onClose}>
      <p className="fb-hint">Усі місця зайняті. Обрана будівля піде в архів, її рівень і бійці збережуться.</p>
      <ul className="yl-rows">
        {stand.map((d) => {
          const about = p.from.dwellings.find((x) => x.id === d.id);
          return (
            <li key={d.id}>
              <div className="yl-about">
                <span className="yl-art">
                  <Facade house={d.id} face={about?.fighters[0]?.troop ?? null} known={p.known} />
                </span>
                <span className="yl-words">
                  <b>{about?.name ?? d.id}</b>
                  <Levels level={d.level} most={about?.cost.length ?? d.level} />
                </span>
              </div>
              <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => p.onPick(d.id)}>
                В архів
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
