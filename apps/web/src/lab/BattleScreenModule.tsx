import {
  applyAction,
  autoPlay,
  type BattleAction,
  type BattleState,
  canUseHero,
  chooseAction,
  createBattle,
  currentUnit,
  defaultBattleRules,
  replayBattle,
  toRecord,
  usableAbilities,
  validTargets,
  verifyReplay,
} from "@atlas/battle";
import { useEffect, useMemo, useState } from "react";
import { BattleScreen } from "../battle-screen/BattleScreen";
import { abilityLibrary, abilityName, sampleBattleInput } from "../battle-screen/sample";

type Mode = "replay" | "play";
const speeds = [1, 2, 4, 8] as const;

/** The test battle, played to the end by strategies and rebuilt from its record — what a replay shows. */
function testReplay(seed: number) {
  const start = createBattle(sampleBattleInput(), seed, defaultBattleRules, abilityLibrary);
  const finished = autoPlay(start, { a: "aggressive", b: "defensive" });
  const replayed = replayBattle(toRecord(finished));
  return { state: replayed, matches: verifyReplay(finished) };
}

const winnerText = (state: BattleState) =>
  !state.result ? "" : state.result.winner === "draw" ? "Нічия." : `Перемога: ${state.sideNames[state.result.winner]}.`;

export function BattleScreenModule() {
  const [mode, setMode] = useState<Mode>("replay");
  const [seed, setSeed] = useState(42);
  const [speed, setSpeed] = useState<number>(2);
  const [run, setRun] = useState(0);

  return (
    <div>
      <p className="muted">
        Арт поки заглушки з маніфесту. Коли Codex додасть атлас <code>sprite-&lt;істота&gt;</code> з кадрами{" "}
        <code>idle</code>, <code>attack</code>, <code>hit</code>, <code>death</code>, <code>ability</code>, екран
        підхопить його сам.
      </p>
      <div className="row">
        <label>
          <input type="radio" checked={mode === "replay"} onChange={() => setMode("replay")} /> Повтор тестового бою
        </label>
        <label>
          <input type="radio" checked={mode === "play"} onChange={() => setMode("play")} /> Грати самому
        </label>
        <label>
          Seed{" "}
          <input
            type="number"
            value={seed}
            onChange={(event) => setSeed(Number(event.target.value) || 0)}
            style={{ width: 80 }}
          />
        </label>
        <span>
          Швидкість:{" "}
          {speeds.map((value) => (
            <button key={value} type="button" disabled={speed === value} onClick={() => setSpeed(value)}>
              ×{value}
            </button>
          ))}
        </span>
        <button type="button" onClick={() => setRun(run + 1)}>
          Почати знову
        </button>
      </div>
      {mode === "replay" ? (
        <ReplayView key={`replay-${seed}-${run}`} seed={seed} speed={speed} />
      ) : (
        <PlayView key={`play-${seed}-${run}`} seed={seed} speed={speed} />
      )}
    </div>
  );
}

function ReplayView({ seed, speed }: { seed: number; speed: number }) {
  const replay = useMemo(() => testReplay(seed), [seed]);
  const [done, setDone] = useState(false);
  return (
    <>
      <p>
        {replay.matches ? "Повтор із запису збігається з боєм ✓" : <span className="error">Повтор розійшовся!</span>}{" "}
        Ходів у записі: {replay.state.moves.length}, подій: {replay.state.log.length}.
      </p>
      <BattleScreen state={replay.state} speed={speed} onIdle={() => setDone(true)} />
      <p className="battle-screen-status">
        {done ? <strong>Повтор завершено. {winnerText(replay.state)}</strong> : "Програється…"}
      </p>
    </>
  );
}

function PlayView({ seed, speed }: { seed: number; speed: number }) {
  const [state, setState] = useState(() => createBattle(sampleBattleInput(), seed, defaultBattleRules, abilityLibrary));
  const [animating, setAnimating] = useState(true);
  const [auto, setAuto] = useState(false);
  const actor = currentUnit(state);
  const playerTurn = actor?.side === "a" && !auto && !animating;

  const act = (action: BattleAction) => {
    setAnimating(true);
    setState((current) => applyAction(current, action));
  };

  // The lair (side b) moves by itself; with «автобій» so does the player's side.
  useEffect(() => {
    const unit = currentUnit(state);
    if (animating || !unit || (unit.side === "a" && !auto)) return;
    const action = chooseAction(state, unit.side === "a" ? "aggressive" : "defensive");
    const timer = setTimeout(() => {
      setAnimating(true);
      setState((current) => (current === state ? applyAction(current, action) : current));
    }, 150);
    return () => clearTimeout(timer);
  }, [animating, auto, state]);

  const targets = playerTurn && actor ? validTargets(state, actor.id) : [];
  const abilities = playerTurn && actor ? usableAbilities(state, actor.id) : [];
  const highlight = { active: animating ? null : (actor?.id ?? null), targets };

  return (
    <>
      <label>
        <input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} /> Автобій (мій загін
        ходить сам)
      </label>
      <BattleScreen
        state={state}
        speed={speed}
        highlight={highlight}
        onIdle={() => setAnimating(false)}
        onTarget={(target) => actor && act({ type: "attack", unit: actor.id, target })}
      />
      <div className="battle-screen-status">
        {state.result ? (
          <strong>Бій завершено. {winnerText(state)}</strong>
        ) : playerTurn && actor ? (
          <div className="row">
            <span>
              Хід: <strong>{actor.name}</strong>. Натисни на ворога з червоною рамкою або:
            </span>
            {targets.map((target) => (
              <button key={target} type="button" onClick={() => act({ type: "attack", unit: actor.id, target })}>
                ⚔ {state.units[target]?.name}
              </button>
            ))}
            {abilities.map((ability) => (
              <button key={ability} type="button" onClick={() => act({ type: "ability", unit: actor.id, ability })}>
                ✦ {abilityName(ability)}
              </button>
            ))}
            {canUseHero(state, actor.id) && (
              <button type="button" onClick={() => act({ type: "hero", unit: actor.id })}>
                ★ Герой: {abilityName(state.input.sides.a.hero?.ability ?? "")}
              </button>
            )}
            <button type="button" onClick={() => act({ type: "skip", unit: actor.id })}>
              Пропустити хід
            </button>
          </div>
        ) : (
          <span className="muted">{animating ? "…" : `Ходить ${actor?.name ?? ""}`}</span>
        )}
      </div>
    </>
  );
}
