import type { FieldBattleSummary } from "@atlas/battle/field";
import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import { Scale } from "../battle3d/Scale";

const EVERY = 30_000;

/** The player's battles that go on right now, asked again twice a minute. */
export function useFronts(): FieldBattleSummary[] {
  const [battles, setBattles] = useState<FieldBattleSummary[]>([]);
  useEffect(() => {
    const ask = () =>
      server
        .battles()
        .then((list) => setBattles(list.filter((b) => b.status === "active")))
        .catch(() => undefined);
    void ask();
    const timer = setInterval(() => !document.hidden && ask(), EVERY);
    return () => clearInterval(timer);
  }, []);
  return battles;
}

/** Battles on top of the map: one touch from a walk to the field. */
export function Fronts({ battles }: { battles: readonly FieldBattleSummary[] }) {
  if (battles.length === 0) return null;
  return (
    <ul className="gh-fronts" aria-label="Твої битви">
      {battles.map((b) => (
        <li key={b.id}>
          <a href={`#/battles/${b.id}`}>
            <b>{b.name}</b>
            <small>
              {b.paused
                ? "на паузі"
                : b.nextTickAt === null
                  ? b.mine
                    ? "розстав загони"
                    : "ворог шикується"
                  : b.mine
                    ? `наказів ${b.points}`
                    : "залога б'ється"}
            </small>
            <Scale own={b.own} foe={b.foe} />
          </a>
        </li>
      ))}
    </ul>
  );
}
