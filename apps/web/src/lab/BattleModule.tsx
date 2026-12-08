import {
  aliveCount,
  applyAction,
  type BattleInput,
  type BattleState,
  createBattle,
  currentUnit,
  type Row,
  type SideId,
  skipTurn,
  unitFromCreature,
  validTargets,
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

const attackNames: Record<string, string> = {
  melee: "ближня",
  ranged: "дальня",
  "magic-area": "магія по ряду",
  piercing: "пробивна",
  assassin: "вбивця",
};

const describeEvent = (state: BattleState, event: BattleState["log"][number]) => {
  const name = (id: string) => state.units[id]?.name ?? id;
  switch (event.type) {
    case "battle_start":
      return `Бій почався (seed ${event.seed}).`;
    case "round_start":
      return `Раунд ${event.round}: ${event.order.map(name).join(" → ")}.`;
    case "skip":
      return `${name(event.unit)} пропускає хід.`;
    case "attack":
      return `${name(event.unit)} атакує ${name(event.target)} (${attackNames[event.kind]}).`;
    case "damage":
      return `  ${name(event.unit)}: −${event.amount} HP${event.killed ? `, загинуло ${event.killed}` : ""}.`;
    case "death":
      return `  ${name(event.unit)} — загін знищено.`;
    case "battle_end":
      return event.winner === "draw" ? "Нічия." : `Перемога: ${state.sideNames[event.winner]}.`;
  }
};

function SideView({ state, side, onTarget }: { state: BattleState; side: SideId; onTarget: (id: string) => void }) {
  const actor = currentUnit(state);
  const active = actor?.id;
  const targets = actor && actor.side !== side ? validTargets(state, actor.id) : [];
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
              <div
                key={slot}
                className={`battle-slot${unit?.id === active ? " active" : ""}${unit && targets.includes(unit.id) ? " target" : ""}${unit && unit.hpLeft <= 0 ? " dead" : ""}`}
              >
                {unit ? (
                  <>
                    {targets.includes(unit.id) ? (
                      <button type="button" className="link" onClick={() => onTarget(unit.id)}>
                        <strong>{unit.name}</strong> ⚔
                      </button>
                    ) : (
                      <strong>{unit.name}</strong>
                    )}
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

  const actor = currentUnit(state);
  const attack = (target: string) => {
    if (actor) setState(applyAction(state, { type: "attack", unit: actor.id, target }));
  };

  return (
    <div>
      <p className="muted">
        Модель бою (етап 2, крок 1): загони з карток, два ряди по 3 місця, черга ходів за швидкістю; рівні швидкості
        розводить seed. Атака (крок 2): натисни на ворога з ⚔ — це ті, кого поточний загін може вдарити за своїм типом
        атаки. Стани й здібності — у наступних кроках.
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
        {actor && (
          <>
            Ходить <strong>{actor.name}</strong> ({attackNames[actor.attackKind]}).{" "}
          </>
        )}
        <button type="button" disabled={Boolean(state.result)} onClick={() => setState(skipTurn(state))}>
          Пропустити хід
        </button>{" "}
        <button type="button" onClick={() => setState(initial)}>
          Спочатку
        </button>
      </p>
      <div className="battle-field">
        <SideView state={state} side="a" onTarget={attack} />
        <SideView state={state} side="b" onTarget={attack} />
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
