import {
  type BattleAction,
  type BattleRecord,
  type BattleState,
  canUseHero,
  currentUnit,
  replayBattle,
  usableAbilities,
} from "@atlas/battle";
import type { LatLng } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { BattleScreen } from "../battle-screen/BattleScreen";
import { getPosition, simulateAt } from "../location/store";
import { describeEvent, SideView } from "./BattleModule";

interface ServerBattle {
  id: string;
  status: "active" | "finished";
  strategy: string;
  deadline: string | null;
  winner: string | null;
  state: BattleState;
}

interface Reward {
  resources: Record<string, number>;
  recruit: { creatureId: string; count: number } | null;
  xp: number;
}

interface LairSummary {
  id: string;
  kind: string;
  level: number;
  lat: number;
  lng: number;
  distance: number;
}

const schaan: LatLng = { lat: 47.1705, lng: 9.514 };

/** A real battle on the server against a lair: start near it, move, watch the clock, or let it play out. */
export function ServerBattleModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [lairs, setLairs] = useState<LairSummary[]>([]);
  const [battle, setBattle] = useState<ServerBattle | null>(null);
  /** The finished battle rebuilt from its record, shown on the battle screen. */
  const [replay, setReplay] = useState<BattleState | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : String(error));
    }
  };

  const loadLairs = useCallback(async () => {
    const at = getPosition() ?? schaan;
    const result = await api<{ objects: LairSummary[] }>(`/dev/world/objects?lat=${at.lat}&lng=${at.lng}&radius=1000`);
    setLairs(result.objects.filter((o) => o.kind === "lair").slice(0, 8));
    const mine = await api<{ battles: Array<{ id: string; status: string }> }>("/battles");
    const active = mine.battles.find((b) => b.status === "active");
    if (active) setBattle((await api<{ battle: ServerBattle }>(`/battles/${active.id}`)).battle);
  }, []);

  useEffect(() => {
    if (loggedIn) loadLairs().catch((error: Error) => setMessage(error.message));
  }, [loggedIn, loadLairs]);

  const start = (lair: LairSummary, quick: boolean) =>
    run(async () => {
      // Stand next to the lair (dev simulator) so the server lets the battle start.
      simulateAt({ lat: lair.lat, lng: lair.lng });
      await api("/location", { method: "POST", body: { lat: lair.lat, lng: lair.lng, source: "simulator" } });
      const result = await api<{ battle: ServerBattle; reward: Reward | null }>("/battles", {
        method: "POST",
        body: { lairId: lair.id, quick },
      });
      setBattle(result.battle);
      setReward(result.reward);
      setReplay(null);
    });

  const move = (action: BattleAction) =>
    run(async () => {
      if (!battle) return;
      const result = await api<{ battle: ServerBattle; reward: Reward | null }>(`/battles/${battle.id}/moves`, {
        method: "POST",
        body: { action },
      });
      setBattle(result.battle);
      setReward(result.reward);
    });

  const refresh = () =>
    run(async () => {
      if (!battle) return;
      const result = await api<{ battle: ServerBattle; reward: Reward | null }>(`/battles/${battle.id}`);
      setBattle(result.battle);
      setReward(result.reward);
    });

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">
          Бій на сервері належить гравцеві. Увійди як тестовий гравець (у нього є стартовий загін).
        </p>
        {message && <p className="error">{message}</p>}
        <button
          type="button"
          onClick={() =>
            api("/auth/dev-login", { method: "POST" })
              .then(() => session.refresh())
              .catch((e: Error) => setMessage(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`))
          }
        >
          Увійти як тестовий гравець
        </button>
      </div>
    );
  }

  const actor = battle ? currentUnit(battle.state) : null;
  const myTurn = battle?.status === "active" && actor?.side === "a";

  return (
    <div>
      <p className="muted">
        Справжній бій на сервері: почати можна лише біля лігва (кнопка ставить тебе поруч через симулятор), далі він
        іде, де б ти не був. На хід — 15 хв; не встиг — ходить твоя стратегія. Лігво ходить саме. «Швидкий бій» дограє
        все одразу. Потрібен імпорт OSM Ліхтенштейну.
      </p>
      {message && <p className="notice">{message}</p>}
      {(!battle || battle.status === "finished") && (
        <>
          <h2>Лігва поруч</h2>
          <ul>
            {lairs.map((lair) => (
              <li key={lair.id}>
                Лігво рівня {lair.level}, {lair.distance} м{" "}
                <button type="button" onClick={() => start(lair, false)}>
                  Бій
                </button>{" "}
                <button type="button" onClick={() => start(lair, true)}>
                  Швидкий бій
                </button>
              </li>
            ))}
            {lairs.length === 0 && <li className="muted">Немає (імпортуй OSM і постав позицію в Ліхтенштейні).</li>}
          </ul>
        </>
      )}
      {battle && (
        <>
          <p>
            {battle.status === "finished" ? (
              <>
                <strong>
                  {battle.winner === "a"
                    ? "Перемога! Лігво зачищено."
                    : battle.winner === "draw"
                      ? "Нічия."
                      : "Поразка."}
                </strong>
                {reward && (
                  <>
                    {" "}
                    Нагорода:{" "}
                    {Object.entries(reward.resources)
                      .map(([r, v]) => `${r} ${v}`)
                      .join(", ") || "без ресурсів"}
                    , досвід картам +{reward.xp}
                    {reward.recruit
                      ? `, приєдналися тимчасові: ${reward.recruit.creatureId} ×${reward.recruit.count}`
                      : ""}
                    .
                  </>
                )}
              </>
            ) : (
              <>
                {myTurn ? "Твій хід" : "Хід лігва"}: <strong>{actor?.name}</strong>. Час на хід — до{" "}
                {battle.deadline ? new Date(battle.deadline).toLocaleTimeString("uk-UA") : "—"}.{" "}
                {myTurn &&
                  actor &&
                  usableAbilities(battle.state, actor.id).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => move({ type: "ability", unit: actor.id, ability: id })}
                    >
                      ✦ {id}
                    </button>
                  ))}{" "}
                {myTurn && actor && canUseHero(battle.state, actor.id) && (
                  <button type="button" onClick={() => move({ type: "hero", unit: actor.id })}>
                    ★ Герой {battle.state.input.sides.a.hero?.name}: {battle.state.input.sides.a.hero?.ability}
                  </button>
                )}{" "}
                {myTurn && actor && (
                  <button type="button" onClick={() => move({ type: "skip", unit: actor.id })}>
                    Пропустити
                  </button>
                )}{" "}
                <button type="button" onClick={refresh}>
                  Оновити
                </button>
              </>
            )}
          </p>
          {battle.status === "finished" && (
            <p>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    const { record } = await api<{ record: BattleRecord }>(`/battles/${battle.id}/record`);
                    setReplay(replayBattle(record));
                  })
                }
              >
                Повтор на екрані бою
              </button>
            </p>
          )}
          {replay && battle.status === "finished" && <BattleScreen key={battle.id} state={replay} speed={2} />}
          <div className="battle-field">
            <SideView state={battle.state} side="a" onTarget={() => undefined} />
            <SideView
              state={battle.state}
              side="b"
              onTarget={(target) => actor && myTurn && move({ type: "attack", unit: actor.id, target })}
            />
          </div>
          <h3>Журнал</h3>
          <ol className="battle-log">
            {battle.state.log.map((event, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the log only grows
              <li key={index}>{describeEvent(battle.state, event)}</li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
