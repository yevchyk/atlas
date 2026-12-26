import { type ReactNode, useMemo, useState } from "react";
import { Barracks } from "../battle3d/Barracks";
import { roster } from "../battle3d/data";
import type { Settled } from "../estate/here";
import "../battle3d/battle3d.css";
import { InFrame } from "./InFrame";

const since = {};
const built = (level: number, archivedAt: number | null = null) => ({ level, since, archivedAt });
const day = 86_400_000;

const starts: Record<string, Omit<Partial<Settled>, "nation">> = {
  "Перші знахідки": { hall: 1, army: { wolf: 41, bear: 2, rats: 12, kozak: 30 }, built: { kurin: built(1) } },
  "Місць не вистачає": {
    hall: 2,
    army: { wolf: 41, bear: 2, "crystal-boar": 1, kozak: 30 },
    cards: ["chort-mill", "rookery", "bat-belfry", "moss-grove", "stone-circle", "zmii-cave", "hrydnytsia"],
    built: {
      kurin: built(3),
      "strilets-yard": built(2),
      "steppe-stable": built(1),
      "chort-mill": built(2),
      rookery: built(1),
      "bat-belfry": built(3),
      "moss-grove": built(1),
      "zmii-cave": built(3),
      "stone-circle": built(2, Date.now() - 3 * day),
      hrydnytsia: built(1, Date.now() - day),
    },
  },
};

/** Houses of fighters with their places, blueprints, the archive and the real places that give a house. */
export function EstateModule() {
  const known = useMemo(() => roster(), []);
  const [name, setName] = useState(Object.keys(starts)[1] as string);
  const [again, setAgain] = useState(0);
  const choose = (next: string): void => {
    localStorage.removeItem(`atlas.barracks.2.lab-${next}`);
    setName(next);
    setAgain((n) => n + 1);
  };
  const keys: ReactNode = Object.keys(starts).map((start) => (
    <button key={start} type="button" aria-pressed={start === name} onClick={() => choose(start)}>
      {start}
    </button>
  ));
  return (
    <div>
      <p>{keys}</p>
      <InFrame>
        <div className="fb fb-hall">
          <Barracks
            key={`${name} ${again}`}
            known={known}
            start={{ nation: "volnytsia", ...starts[name], name: `lab-${name}` }}
            tab="buildings"
            onBattles={() => undefined}
          />
        </div>
      </InFrame>
    </div>
  );
}
