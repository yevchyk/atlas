import type { PlayerNation } from "@atlas/shared";
import { useState } from "react";
import { HallHead } from "../battle3d/HallHead";
import { nations } from "../battle3d/words";
import { type SampleStart, SampleTown, startNames } from "../castle/SampleTown";
import { Wallet } from "../ui/Resource";
import { InFrame } from "./InFrame";

const mine = ["volnytsia", "kniazivstvo", "zona"] as const satisfies readonly PlayerNation[];

/** The town in 3D without a server: any nation, any size, and a clock sixty times faster than the real one. */
export function TownModule() {
  const [nation, setNation] = useState<PlayerNation>("volnytsia");
  const [start, setStart] = useState<SampleStart>("town");
  return (
    <div>
      <p className="muted">
        Справжні будівлі й ціни без сервера. Хвилина гри минає за секунду, тож будівництво видно від першого каменя до
        даху.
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
        ))}
      </p>
      <InFrame>
        <div className="fb fb-hall">
          <SampleTown
            key={`${nation}.${start}`}
            nation={nation}
            start={start}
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
