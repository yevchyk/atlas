import type { PlayerNation, YardView } from "@atlas/shared";
import { useMemo, useState } from "react";
import { sources } from "../battle3d/data";
import { nations } from "../battle3d/words";
import { Visit } from "../castle/Visit";
import { InFrame } from "./InFrame";

const all = ["volnytsia", "kniazivstvo", "zona"] as const satisfies readonly PlayerNation[];

const yardOf = (nation: PlayerNation): YardView => ({
  id: `lab-visit-${nation}`,
  owner: "Соломія",
  nation,
  mine: false,
  levels: { "town-hall": 2, storage: 1, market: 2, infirmary: 1, kurin: 2, hrydnytsia: 2, "stalker-den": 2 },
  places: ["stork", "banner", null, "cauldron", "hives", "star"],
  presents: ["loaf", "pumpkin"],
  greeted: false,
  siege: true,
});

/** Somebody's yard without a server: a present can be left again and again. */
export function VisitModule() {
  const [nation, setNation] = useState<PlayerNation>("volnytsia");
  const [yard, setYard] = useState(() => yardOf(nation));
  const from = useMemo(() => sources([]), []);
  const start = (n: PlayerNation) => {
    setNation(n);
    setYard(yardOf(n));
  };
  return (
    <div>
      <p className="muted">Чужий двір очима гостя: роздивитись доми, торкнутись речей на майдані, лишити гостинець.</p>
      <p>
        {all.map((n) => (
          <button key={n} type="button" disabled={n === nation} onClick={() => start(n)}>
            {nations[n]}
          </button>
        ))}{" "}
        <button type="button" onClick={() => setYard({ ...yard, greeted: false })}>
          Новий день
        </button>
      </p>
      <InFrame>
        <div className="fb fb-hall">
          <Visit
            key={nation}
            yard={yard}
            from={from}
            onPresent={(present) => setYard({ ...yard, presents: [present, ...yard.presents], greeted: true })}
            onSiege={() => undefined}
            onBack={() => start(nation)}
          />
        </div>
      </InFrame>
    </div>
  );
}
