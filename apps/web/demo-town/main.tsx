import type { PlayerNation } from "@atlas/shared";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { nations } from "../src/battle3d/words";
import { type SampleStart, SampleTown, startNames } from "../src/castle/SampleTown";
import { sound } from "../src/sound/player";
import { Wallet } from "../src/ui/Resource";
import "./demo.css";

const mine: readonly PlayerNation[] = ["volnytsia", "kniazivstvo", "zona"];

/** The town on its own page, without the server and the rest of the game: `pnpm --filter @atlas/web demo:town`. */
function Demo() {
  const [nation, setNation] = useState<PlayerNation>("volnytsia");
  const [start, setStart] = useState<SampleStart>("town");
  return (
    <div className="fb fb-hall demo-town">
      <SampleTown
        key={`${nation}.${start}`}
        nation={nation}
        start={start}
        top={(balances) => (
          <header className="ui-top">
            <Wallet balances={balances} />
          </header>
        )}
      />
      <footer>
        <div className="fb-segment">
          {mine.map((n) => (
            <button
              key={n}
              type="button"
              className={n === nation ? "on" : ""}
              aria-pressed={n === nation}
              onClick={() => setNation(n)}
            >
              {nations[n]}
            </button>
          ))}
        </div>
        <div className="fb-segment">
          {(Object.keys(startNames) as SampleStart[]).map((s) => (
            <button
              key={s}
              type="button"
              className={s === start ? "on" : ""}
              aria-pressed={s === start}
              onClick={() => setStart(s)}
            >
              {startNames[s]}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}

const root = document.getElementById("root");
sound.arm();
if (root) createRoot(root).render(<Demo />);
