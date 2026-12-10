import {
  aliveCount,
  type BattleInput,
  type BattleState,
  createBattle,
  currentUnit,
  type Row,
  type SideId,
  skipTurn,
  unitFromCreature,
} from "@atlas/battle";
import type { Creature } from "@atlas/shared";
import { useMemo, useState } from "react";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";

const creatures = {
  sentinel: mossSentinel as Creature,
  gunner: cogGunner as Creature,
  healer: willowHealer as Creature,
};

/** Two fixed squads made of the content creatures. */
function sampleInput(): BattleInput {
  return {
    sides: {
      a: {
        name: "Вартові гаю",
        units: [
          unitFromCreature(creatures.sentinel, { id: "a1", count: 6, row: "front", slot: 1 }),
          unitFromCreature(creatures.healer, { id: "a2", count: 4, row: "back", slot: 0 }),
          unitFromCreature(creatures.gunner, { id: "a3", count: 3, row: "back", slot: 2 }),
        ],
      },
      b: {
        name: "Залізна гільдія",
        units: [
          unitFromCreature(creatures.sentinel, { id: "b1", count: 5, row: "front", slot: 0 }),
          unitFromCreature(creatures.gunner, { id: "b2", count: 5, row: "back", slot: 1, temporary: true }),
        ],
      },
    },
  };
}

const describeEvent = (state: BattleState, event: BattleState["log"][number]) => {
  const name = (id: string) => state.units[id]?.name ?? id;
  switch (event.type) {
    case "battle_start":
      return `Бій почався (seed ${event.seed}).`;
    case "round_start":
      return `Раунд ${event.round}: ${event.order.map(name).join(" → ")}.`;
    case "skip":
      return `${name(event.unit)} пропускає хід.`;
    case "battle_end":
      return event.winner === "draw" ? "Нічия." : `Перемога: ${state.sideNames[event.winner]}.`;
  }
};

function SideView({ state, side }: { state: BattleState; side: SideId }) {
  const active = currentUnit(state)?.id;
  const rowsFor: Row[] = side === "a" ? ["back", "front"] : ["front", "back"];
  return (
    <div className="battle-side">
      <h3>{state.sideNames[side]}</h3>
      {rowsFor.map((row) => (
        <div key={row} className="battle-row">
          <span className="muted">{row === "front" ? "передній" : "задній"}</span>
          {[0, 1, 2].map((slot) => {
            const unit = Object.values(state.units).find((u) => u.side === side && u.row === row && u.slot === slot);
            return (
              <div key={slot} className={`battle-slot${unit?.id === active ? " active" : ""}`}>
                {unit ? (
                  <>
                    <strong>{unit.name}</strong>
                    <span>
                      ×{aliveCount(unit)} · {unit.hpLeft} HP · швидкість {unit.stats.speed}
                      {unit.temporary ? " · тимчасові" : ""}
                    </span>
                  </>
                ) : (
                  <span className="muted">—</span>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function BattleModule() {
  const [seed, setSeed] = useState(42);
  const initial = useMemo(() => createBattle(sampleInput(), seed), [seed]);
  const [state, setState] = useState<BattleState>(initial);
  const [shownSeed, setShownSeed] = useState(seed);
  if (shownSeed !== seed) {
    setShownSeed(seed);
    setState(initial);
  }

  return (
    <div>
      <p className="muted">
        Модель бою (етап 2, крок 1): загони з карток, два ряди по 3 місця, черга ходів за швидкістю; рівні швидкості
        розводить seed. Атаки, стани й здібності з'являться в наступних кроках — поки можна лише пропускати хід.
      </p>
      <p>
        Seed{" "}
        <input
          type="number"
          value={seed}
          onChange={(e) => setSeed(Math.trunc(Number(e.target.value) || 0))}
          style={{ width: 90 }}
        />{" "}
        Раунд {state.round} з {state.maxRounds}.{" "}
        <button type="button" disabled={Boolean(state.result)} onClick={() => setState(skipTurn(state))}>
          Пропустити хід
        </button>{" "}
        <button type="button" onClick={() => setState(initial)}>
          Спочатку
        </button>
      </p>
      <div className="battle-field">
        <SideView state={state} side="a" />
        <SideView state={state} side="b" />
      </div>
      <h3>Журнал</h3>
      <ol className="battle-log">
        {state.log.map((event, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the log only grows; index is its identity
          <li key={index}>{describeEvent(state, event)}</li>
        ))}
      </ol>
    </div>
  );
}
