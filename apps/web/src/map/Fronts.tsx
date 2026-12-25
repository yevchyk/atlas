import type { FieldBattleSummary } from "@atlas/battle/field";
import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import { Scale } from "../battle3d/Scale";
import { signOf } from "../ui/art";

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

/** What a battle waits for, in two words. */
function stateOf({ paused, nextTickAt, mine }: FieldBattleSummary): string {
  if (paused) return "Бій на паузі";
  if (nextTickAt === null) return mine ? "Бій чекає" : "Облога!";
  return mine ? "Бій триває" : "Замок б'ється";
}

/** Battles on top of the map: one touch from a walk to the field. */
export function Fronts({ battles }: { battles: readonly FieldBattleSummary[] }) {
  if (battles.length === 0) return null;
  return (
    <ul className="gh-fronts" aria-label="Твої битви">
      {battles.map((b) => (
        <li key={b.id}>
          <a className="gh-plate" href={`#/battles/${b.id}`} aria-label={`${b.name}: ${stateOf(b)}`}>
            <img src={signOf("nav-battles") ?? ""} alt="" />
            <b>{stateOf(b)}</b>
            <Scale own={b.own} foe={b.foe} />
          </a>
        </li>
      ))}
    </ul>
  );
}
