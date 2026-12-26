import type { PlayerNation, WallsView } from "@atlas/shared";
import { useState } from "react";
import { HallHead } from "../battle3d/HallHead";
import { nations } from "../battle3d/words";
import { type SampleStart, SampleTown, startNames, wallsOfStart } from "../castle/SampleTown";
import { Wallet } from "../ui/Wallet";
import { InFrame } from "./InFrame";

const mine = ["volnytsia", "kniazivstvo", "zona"] as const satisfies readonly PlayerNation[];

const walls: Record<string, WallsView> = {
  "Без мурів": wallsOfStart.hamlet,
  "Паркан почато": { ring: 40, broken: 0, gate: false, towers: 1 },
  "Мури є": { ring: 100, broken: 0, gate: true, towers: 4 },
  "Після облоги": { ring: 45, broken: 55, gate: false, towers: 2 },
};

/** The town in 3D without a server: any nation, any size, and a clock sixty times faster than the real one. */
export function TownModule() {
  const [nation, setNation] = useState<PlayerNation>("volnytsia");
  const [start, setStart] = useState<SampleStart>("town");
  const [ring, setRing] = useState<string | null>(null);
  return (
    <div>
      <p className="muted">
        Справжні будівлі й ціни без сервера. Хвилина гри минає за секунду, тож будівництво видно від першого каменя до
        даху. Мури ростуть перед очима: спершу двір без мурів, тоді «Мури є».
      </p>
      <p>
        {mine.map((n) => (
          <button key={n} type="button" disabled={n === nation} onClick={() => setNation(n)}>
            {nations[n]}
          </button>
        ))}{" "}
        {(Object.keys(startNames) as SampleStart[]).map((s) => (
          <button key={s} type="button" disabled={s === start} onClick={() => setStart(s)}>
            {startNames[s]}
          </button>
        ))}{" "}
        {Object.keys(walls).map((w) => (
          <button key={w} type="button" disabled={w === ring} onClick={() => setRing(w)}>
            {w}
          </button>
        ))}
      </p>
      <InFrame>
        <div className="fb fb-hall">
          <SampleTown
            key={`${nation}.${start}`}
            nation={nation}
            start={start}
            {...(ring ? { walls: walls[ring] as WallsView } : {})}
            top={(balances) => (
              <HallHead
                page="castle"
                admin={false}
                title={null}
                wallet={<Wallet balances={balances} />}
                onPage={() => undefined}
              />
            )}
          />
        </div>
      </InFrame>
    </div>
  );
}
