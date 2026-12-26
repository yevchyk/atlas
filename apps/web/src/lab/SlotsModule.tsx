import type { Army, LeaderView } from "@atlas/shared";
import { useMemo, useState } from "react";
import { roster, slotRules } from "../battle3d/data";
import { sampleBands, sampleLeaders } from "../battle3d/sample";
import { type Camped, placeHere, releaseHere, standingsHere } from "../battle3d/slots/here";
import { SlotBoard } from "../battle3d/slots/SlotBoard";
import "../battle3d/battle3d.css";
import { InFrame } from "./InFrame";

const known = roster();
const captain = sampleLeaders("volnytsia");
const leaders: LeaderView[] = [
  ...captain,
  ...captain.map((l) => ({ ...l, id: "sentinel", name: "Сторож Моху", title: "Страж моху", model: "moss-sentinel" })),
];
const bands = sampleBands.volnytsia;
const armies: Record<string, Army> = {
  Мале: { kozak: 60, strilets: 40, vershnyk: 12 },
  Велике: { kozak: 260, strilets: 180, vershnyk: 60, mavka: 30, kharakternyk: 24, druzhynnyk: 70, vytiaz: 14 },
};
const levels = slotRules.levels.map((_, i) => i);

/** Two heroes, a castle and more fighters than there is room for: every rule of the places can be tried by hand. */
export function SlotsModule() {
  const [camped, setCamped] = useState<Camped>({ army: armies.Велике ?? {}, holdings: {} });
  const [level, setLevel] = useState(1);
  const [oneSquad, setOneSquad] = useState(slotRules.oneSquad);
  const about = useMemo(
    () => ({ known, leaders, bands, barracks: level, rules: { ...slotRules, oneSquad } }),
    [level, oneSquad],
  );
  const army = useMemo(() => standingsHere(camped, about), [camped, about]);
  return (
    <div>
      <p>
        <label>
          Казарма{" "}
          <select value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            {levels.map((i) => (
              <option key={i} value={i + 1}>
                {i + 1} рівня
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          <input type="checkbox" checked={oneSquad} onChange={(e) => setOneSquad(e.target.checked)} /> не більше повного
          загону в комірці
        </label>{" "}
        {Object.entries(armies).map(([name, all]) => (
          <button key={name} type="button" onClick={() => setCamped({ army: all, holdings: {} })}>
            {name} військо
          </button>
        ))}
      </p>
      <InFrame>
        <div className="fb fb-hall">
          <div className="fb-hall-body">
            <SlotBoard
              army={army}
              bands={bands}
              known={known}
              rules={about.rules}
              onPlaces={(places) => setCamped(placeHere(camped, places, about))}
              onRelease={(squad) => setCamped(releaseHere(camped, squad, about))}
            />
          </div>
        </div>
      </InFrame>
    </div>
  );
}
