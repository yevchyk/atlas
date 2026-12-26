import type { NightPlan } from "@atlas/battle/field";
import { useMemo, useState } from "react";
import { roster } from "../battle3d/data";
import { type Last, LastNight, Tonight } from "../battle3d/online/Night";
import { Morning } from "../map/Morning";
import "../map/home.css";
import { InFrame } from "./InFrame";

const held: Last = {
  date: "2026-12-25",
  nation: "volnytsia",
  horde: "Чортів потоп",
  hordeId: "flood",
  advice: "Паркан упоперек стежки: юрба застрягне під вежами.",
  won: true,
  held: 3,
  best: 5,
  worth: 510,
  own: 64,
  foe: 0,
  broken: 0,
  loot: { gold: 130, wood: 1, ore: 1 },
  joined: { rats: 10 },
  seen: false,
  replay: true,
};
const fallen: Last = { ...held, won: false, held: 0, own: 0, foe: 41, broken: 6, loot: {}, joined: {} };

const plan = (): NightPlan => ({
  strikesAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
  horde: {
    id: "wolves",
    name: "Вовча ніч",
    way: "оббігають стіну з краю",
    about: "Швидкі й голодні. Оббігають стіну там, де вона кінчається.",
    advice: "Замкни паркан без щілин, а за ним постав вежі.",
    doctrine: "aggressive",
    squads: [
      { troop: "wolf", count: 36 },
      { troop: "pes", count: 46 },
      { troop: "rats", count: 45 },
    ],
  },
  format: "quick",
  worth: 590,
  wave: 3,
  own: 383,
  odds: { held: 3, tries: 5 },
  held: 3,
  loot: { gold: 145, wood: 1, ore: 1 },
  staysIn: 3,
});

const views = { map: "На мапі", held: "Вистояв", fallen: "Прорвались", tonight: "Сьогодні" } as const;

/** The morning after and the evening before, on made-up numbers: no server, and the buttons do nothing. */
export function NightModule() {
  const [view, setView] = useState<keyof typeof views>("held");
  const known = useMemo(() => roster(), []);
  const tonight = useMemo(plan, []);
  const last = view === "fallen" ? fallen : held;
  const doings = { known, busy: false, said: null, onWatch: () => undefined, onTake: () => setView("tonight") };
  return (
    <div>
      <p>
        {(Object.keys(views) as Array<keyof typeof views>).map((id) => (
          <button key={id} type="button" aria-pressed={id === view} onClick={() => setView(id)}>
            {views[id]}
          </button>
        ))}
      </p>
      <InFrame>
        <div className="fb fb-hall">
          {view === "map" ? (
            <div className="gh-bottom">
              {[fallen, held].map((last) => (
                <div key={last.horde} className="gh-one">
                  <Morning last={last} />
                </div>
              ))}
            </div>
          ) : view === "tonight" ? (
            <Tonight plan={tonight} last={{ ...held, seen: true }} {...doings} />
          ) : (
            <LastNight last={last} {...doings} />
          )}
        </div>
      </InFrame>
    </div>
  );
}
