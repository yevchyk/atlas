import type { LatLng, TroopSources, WondersView } from "@atlas/shared";
import { useMemo, useState } from "react";
import type { Roster } from "../battle3d/data";
import { Icon } from "../battle3d/icons";
import { Facade } from "../castle/Facade";
import { many } from "../ui/words";
import { journey, sortWonders, type Wonder } from "./wonders";
import "../castle/ledger.css";
import "./estate.css";

const placeOnMap = ({ lat, lng }: LatLng) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

/** Real places of Ukraine that give a house: whoever comes there, or earns it near home, takes it. */
export function Wonders(p: {
  view: WondersView;
  /** Where the phone is; it is not told to anybody. */
  here: LatLng | null;
  from: TroopSources;
  known: Roster;
  busy?: boolean | undefined;
  onVisit: (id: string) => void;
}) {
  const list = useMemo(() => sortWonders(p.view, p.here), [p.view, p.here]);
  const [open, setOpen] = useState<string | null>(null);
  const need = p.view.wonders.find((w) => w.task)?.task?.need;
  const rows = (wonders: readonly Wonder[]) => (
    <ul className="yl-rows">
      {wonders.map((w) => (
        <Row key={w.id} {...p} of={w} open={w.id === open} onOpen={() => setOpen(w.id === open ? null : w.id)} />
      ))}
    </ul>
  );
  const quiet = list.filter((w) => !w.at && !w.task && !w.taken);
  const others = list.filter((w) => !quiet.includes(w));
  return (
    <div className="yl">
      <p className="fb-hint">
        Прийди до справжнього місця, і воно подарує вже збудовану будівлю. З кожного один подарунок. Їдь лише туди, куди
        безпечно.
      </p>
      {rows(others)}
      {quiet.length > 0 && (
        <section className="es-group">
          <h2 className="es-line">
            <span>Коли там стане тихо</span>
          </h2>
          <p className="fb-hint">
            Там війна, і ми нікого туди не кличемо. Чий замок стоїть у тому краї, бере ту саму будівлю біля дому
            {need ? `, за ${many(need, ["перемогу", "перемоги", "перемог"])} у лігвах` : ", за перемоги в лігвах"}.
          </p>
          {rows(quiet)}
        </section>
      )}
    </div>
  );
}

function Row(
  p: Omit<Parameters<typeof Wonders>[0], "view" | "here"> & { of: Wonder; open: boolean; onOpen: () => void },
) {
  const { of: w, from, known } = p;
  const house = from.dwellings.find((d) => d.id === w.gives);
  const who = house?.fighters.map((f) => known.troops[f.troop]?.name ?? f.troop).join(", ");
  return (
    <li className={w.taken ? "unbuilt" : ""}>
      <button type="button" className="yl-about" aria-expanded={p.open} onClick={p.onOpen}>
        <span className="yl-art">
          <Facade house={house?.id ?? ""} face={house?.fighters[0]?.troop ?? null} known={known} />
        </span>
        <span className="yl-words">
          <b>{w.name}</b>
          <small>{lineOf(w)}</small>
          {w.task && !w.ready && !w.taken && (
            <span className="fb-bar">
              <i style={{ width: `${(100 * w.task.won) / w.task.need}%` }} />
            </span>
          )}
        </span>
      </button>
      {w.taken ? (
        <Icon name="tick" size={26} />
      ) : (
        w.ready && (
          <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onVisit(w.id)}>
            Забрати
          </button>
        )
      )}
      {p.open && (
        <div className="es-tale">
          <p>{w.about}</p>
          {house && (
            <p>
              Дарує: <b>{house.name}</b>
              {who && ` (${who})`}
            </p>
          )}
          {w.at && (
            <a className="fb-quiet" href={placeOnMap(w.at)} target="_blank" rel="noreferrer">
              Де це
            </a>
          )}
        </div>
      )}
    </li>
  );
}

/** One line under the name: the region, how far it is, or what is left to do near home. */
function lineOf(w: Wonder): string {
  if (w.taken) return `${w.region}. Подарунок у тебе`;
  if (!w.gives) return `${w.region}. Усе, що тут дають, ти вже маєш`;
  if (w.task) return w.ready ? "Твій край. Подарунок зароблено" : `Твій край. Лігва: ${w.task.won} з ${w.task.need}`;
  if (w.ready) return `${w.region}. Ти на місці`;
  return w.away === null ? w.region : `${w.region}, ${journey(w.away)}`;
}
