import {
  aliveCount,
  applyAction,
  autoPlay,
  type BattleInput,
  type BattleState,
  chooseAction,
  createBattle,
  currentUnit,
  defaultBattleRules,
  type ReplayStep,
  type Row,
  replaySteps,
  type SideId,
  type StatusKind,
  type StrategyId,
  skipTurn,
  statusKinds,
  strategyIds,
  toRecord,
  unitFromCreature,
  usableAbilities,
  validTargets,
  verifyReplay,
  withStatus,
} from "@atlas/battle";
import type { Ability, Creature } from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import abilitiesJson from "../../../../content/abilities.json";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";

const library = abilitiesJson as Ability[];
const abilityName = (id: string) => library.find((a) => a.id === id)?.name ?? id;

const creatures = {
  sentinel: mossSentinel as Creature,
  gunner: cogGunner as Creature,
  healer: willowHealer as Creature,
};

/** Two fixed squads made of the content creatures. */
function sampleInput(context: BattleInput["context"] = {}): BattleInput {
  return {
    context,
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

const statusNames: Record<StatusKind, string> = {
  poison: "отрута",
  burn: "горіння",
  stun: "оглушення",
  shield: "щит",
  rage: "лють",
  armor: "броня",
  turret: "турель",
  inspire: "натхнення",
};

const terrainNames: Record<string, string> = {
  forest: "ліс",
  water: "вода",
  meadow: "луки",
  mountains: "гори",
  residential: "житлові квартали",
  industrial: "промзона",
  center: "центр",
};
const weatherNames: Record<string, string> = {
  clear: "ясно",
  rain: "дощ",
  snow: "сніг",
  storm: "гроза",
  heat: "спека",
  fog: "туман",
};

const strategyNames: Record<StrategyId, string> = {
  aggressive: "агресивна",
  defensive: "оборонна",
  "focus-strongest": "фокус на сильного",
  "protect-temporary": "берегти тимчасових",
};

export const describeEvent = (state: BattleState, event: BattleState["log"][number]) => {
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
    case "status":
      return `  ${name(event.unit)}: ${statusNames[event.status]} на ${event.turns} х.${event.power ? ` (сила ${event.power})` : ""}`;
    case "status_tick":
      return `${name(event.unit)}: ${statusNames[event.status]}`;
    case "status_end":
      return `  ${name(event.unit)}: ${statusNames[event.status]} минає.`;
    case "shield_absorb":
      return `  ${name(event.unit)}: щит поглинув ${event.amount}.`;
    case "stunned":
      return `${name(event.unit)} оглушений і пропускає хід.`;
    case "ability":
      return `${name(event.unit)}: «${abilityName(event.ability)}».`;
    case "heal":
      return `  ${name(event.unit)}: +${event.amount} HP.`;
    case "bonus": {
      const sources = { synergy: "синергія фракції", terrain: "місцевість", weather: "погода" };
      const pct = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x * 100)}%`;
      return `${name(event.unit)}: ${sources[event.source]} — атака ${pct(event.attack)}${event.defense ? `, захист ${pct(event.defense)}` : ""}.`;
    }
    case "battle_end":
      return event.winner === "draw" ? "Нічия." : `Перемога: ${state.sideNames[event.winner]}.`;
  }
};

export function SideView({
  state,
  side,
  onTarget,
}: {
  state: BattleState;
  side: SideId;
  onTarget: (id: string) => void;
}) {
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
                className={`battle-slot${unit && unit.id === active ? " active" : ""}${unit && targets.includes(unit.id) ? " target" : ""}${unit && unit.hpLeft <= 0 ? " dead" : ""}`}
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
                      ×{aliveCount(unit)} · {unit.hpLeft} HP · швидкість {unit.stats.speed} · енергія {unit.energy}
                      {unit.temporary ? " · тимчасові" : ""}
                    </span>
                    {unit.statuses.length > 0 && (
                      <span className="statuses">
                        {unit.statuses
                          .map((st) => `${statusNames[st.kind]} ${st.turns}х${st.power ? `/${st.power}` : ""}`)
                          .join(", ")}
                      </span>
                    )}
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
  const [terrain, setTerrain] = useState("");
  const [weather, setWeather] = useState("");
  const initial = useMemo(
    () =>
      createBattle(
        sampleInput({ terrain: terrain || undefined, weather: weather || undefined }),
        seed,
        defaultBattleRules,
        library,
      ),
    [seed, terrain, weather],
  );
  const [state, setState] = useState<BattleState>(initial);
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    setState(initial);
  }

  const [strategies, setStrategies] = useState<Record<SideId, StrategyId>>({ a: "aggressive", b: "defensive" });
  const [replay, setReplay] = useState<{ steps: ReplayStep[]; index: number } | null>(null);
  const [replayCheck, setReplayCheck] = useState<boolean | null>(null);

  // The replay rebuilds the battle from its record (line-up, seed, moves) and shows it step by step.
  useEffect(() => {
    if (!replay) return;
    if (replay.index >= replay.steps.length) {
      setReplay(null);
      return;
    }
    const step = replay.steps[replay.index];
    if (step) setState(step.state);
    const timer = setTimeout(() => setReplay({ ...replay, index: replay.index + 1 }), 250);
    return () => clearTimeout(timer);
  }, [replay]);
  const [statusUnit, setStatusUnit] = useState("b1");
  const [statusKind, setStatusKind] = useState<StatusKind>("poison");
  const [statusPower, setStatusPower] = useState(20);
  const actor = currentUnit(state);
  const attack = (target: string) => {
    if (actor) setState(applyAction(state, { type: "attack", unit: actor.id, target }));
  };

  return (
    <div>
      <p className="muted">
        Модель бою (етап 2, крок 1): загони з карток, два ряди по 3 місця, черга ходів за швидкістю; рівні швидкості
        розводить seed. Атака (крок 2): натисни на ворога з ⚔ — це ті, кого поточний загін може вдарити за своїм типом
        атаки. Стани (крок 3) можна накласти вручну. Здібності (крок 4) — з бібліотеки: пасивні спрацьовують самі (стіна
        щитів на початку бою), активні (✦) з'являються, коли загін накопичить енергію — по одній за свій хід. Стратегії
        (крок 5) ходять за гравця, який не встиг: можна зробити один хід стратегією або дограти бій до кінця. Повтор
        (крок 6) відбудовує бій із запису: склад, seed і ходи — і програє його.
      </p>
      <p>
        Місцевість{" "}
        <select value={terrain} onChange={(e) => setTerrain(e.target.value)}>
          <option value="">—</option>
          {Object.entries(terrainNames).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>{" "}
        погода{" "}
        <select value={weather} onChange={(e) => setWeather(e.target.value)}>
          <option value="">—</option>
          {Object.entries(weatherNames).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>{" "}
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
            {usableAbilities(state, actor.id).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setState(applyAction(state, { type: "ability", unit: actor.id, ability: id }))}
              >
                ✦ {abilityName(id)}
              </button>
            ))}{" "}
          </>
        )}
        <button type="button" disabled={Boolean(state.result)} onClick={() => setState(skipTurn(state))}>
          Пропустити хід
        </button>{" "}
        <button type="button" onClick={() => setState(initial)}>
          Спочатку
        </button>
      </p>
      <p>
        Стратегії:{" "}
        {(["a", "b"] as const).map((side) => (
          <span key={side}>
            {state.sideNames[side]}{" "}
            <select
              value={strategies[side]}
              onChange={(e) => setStrategies({ ...strategies, [side]: e.target.value as StrategyId })}
            >
              {strategyIds.map((id) => (
                <option key={id} value={id}>
                  {strategyNames[id]}
                </option>
              ))}
            </select>{" "}
          </span>
        ))}
        <button
          type="button"
          disabled={!actor}
          onClick={() => actor && setState(applyAction(state, chooseAction(state, strategies[actor.side])))}
        >
          Хід стратегією
        </button>{" "}
        <button type="button" disabled={!actor} onClick={() => setState(autoPlay(state, strategies))}>
          Автобій до кінця
        </button>{" "}
        <button
          type="button"
          disabled={state.moves.length === 0 || replay !== null}
          onClick={() => {
            setReplayCheck(verifyReplay(state));
            setReplay({ steps: replaySteps(toRecord(state)), index: 0 });
          }}
        >
          Програти повтор ({state.moves.length} ходів)
        </button>
        {replayCheck !== null && (
          <span className={replayCheck ? "muted" : "error"}>
            {" "}
            {replayCheck ? "Повтор із запису збігається з боєм ✓" : "Повтор розійшовся з боєм!"}
          </span>
        )}
        {state.result && (
          <strong>
            {" "}
            {state.result.winner === "draw" ? "Нічия" : `Перемога: ${state.sideNames[state.result.winner]}`} (раунд{" "}
            {Math.min(state.round, state.maxRounds)})
          </strong>
        )}
      </p>
      <p>
        Накласти стан:{" "}
        <select value={statusUnit} onChange={(e) => setStatusUnit(e.target.value)}>
          {Object.values(state.units).map((u) => (
            <option key={u.id} value={u.id}>
              {state.sideNames[u.side]}: {u.name}
            </option>
          ))}
        </select>{" "}
        <select value={statusKind} onChange={(e) => setStatusKind(e.target.value as StatusKind)}>
          {statusKinds.map((k) => (
            <option key={k} value={k}>
              {statusNames[k]}
            </option>
          ))}
        </select>{" "}
        сила{" "}
        <input
          type="number"
          min={0}
          value={statusPower}
          onChange={(e) => setStatusPower(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
          style={{ width: 70 }}
        />{" "}
        <button
          type="button"
          disabled={Boolean(state.result)}
          onClick={() => setState(withStatus(state, statusUnit, { kind: statusKind, turns: 3, power: statusPower }))}
        >
          Накласти на 3 ходи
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
