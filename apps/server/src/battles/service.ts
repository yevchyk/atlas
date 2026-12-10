import { randomInt } from "node:crypto";
import {
  aliveCount,
  applyAction,
  autoPlay,
  type BattleAction,
  type BattleState,
  chooseAction,
  createBattle,
  currentUnit,
  InvalidActionError,
  type StrategyId,
  strategyIds,
} from "@atlas/battle";
import { cellSteps } from "@atlas/shared";
import { lockSquadForBattle, releaseCardsAfterBattle } from "../cards/service";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { assignHero, HeroError, heroForBattle, playerBattleLimit, releaseHero } from "../heroes/service";
import { getPlayerCell } from "../location/store";
import { clearObject, getLair, lairSide } from "../world/lairs";
import { type BattleKind, loadBattleConfig } from "./config";

export class BattleError extends Error {
  constructor(
    public readonly code:
      | "location_required"
      | "too_far"
      | "not_found"
      | "already_cleared"
      | "too_many_battles"
      | "no_free_hero"
      | "not_yours"
      | "finished"
      | "not_your_turn"
      | "invalid_move",
    message: string,
  ) {
    super(message);
  }
}

export interface BattleRow {
  id: string;
  player_id: string;
  kind: BattleKind;
  target_id: string;
  strategy: StrategyId;
  status: "active" | "finished";
  state: BattleState;
  turn_deadline: Date | null;
  winner: string | null;
  /** The hero who leads the battle, if the player has one free. */
  hero_id: string | null;
  created_at: Date;
  finished_at: Date | null;
}

/** Notified when a battle needs a timer (a new deadline). The BullMQ queue plugs in here. */
export type DeadlineScheduler = (battleId: string, deadline: Date) => Promise<void> | void;
let scheduleDeadline: DeadlineScheduler = () => undefined;
export function setDeadlineScheduler(scheduler: DeadlineScheduler): void {
  scheduleDeadline = scheduler;
}

/** Called once a battle ends, inside its transaction. Rewards (issue B11) plug in here. */
export type FinishHook = (client: PoolClient, battle: BattleRow) => Promise<void>;
const finishHooks: FinishHook[] = [];
export function onBattleFinished(hook: FinishHook): void {
  finishHooks.push(hook);
}

const PLAYER = "a";
const turnMs = (kind: BattleKind) => loadBattleConfig().timing.turnSeconds[kind] * 1000;

/** Plays the side the server controls (the lair) until it is the player's turn or the battle is over. */
function advanceOpponent(state: BattleState): BattleState {
  let current = state;
  for (let guard = 0; guard < 10_000; guard++) {
    const unit = currentUnit(current);
    if (!unit || unit.side === PLAYER) return current;
    current = applyAction(current, chooseAction(current, "aggressive"));
  }
  return current;
}

/**
 * Lazy turn clock: for every deadline that has passed, the player's strategy makes the move and the
 * clock starts again from that deadline. Deterministic, so it does not matter whether a BullMQ timer or
 * a player looking at the battle triggers it.
 */
function catchUp(row: BattleRow, now: number): { state: BattleState; deadline: Date | null } {
  let state = row.state;
  let deadline = row.turn_deadline?.getTime() ?? null;
  while (!state.result && deadline !== null && deadline <= now) {
    state = advanceOpponent(applyAction(state, chooseAction(state, row.strategy)));
    deadline += turnMs(row.kind);
  }
  return { state, deadline: state.result ? null : deadline === null ? null : new Date(deadline) };
}

async function finish(client: PoolClient, row: BattleRow): Promise<void> {
  const state = row.state;
  const survivors = new Map<string, number>();
  for (const unit of Object.values(state.units)) {
    if (unit.side === PLAYER) survivors.set(unit.id, aliveCount(unit));
  }
  await releaseCardsAfterBattle(client, row.id, survivors);
  // A hero whose battle is lost (not a draw) is out for a while.
  await releaseHero(client, row.id, state.result?.winner === "b");
  if (row.kind === "lair" && state.result?.winner === PLAYER) await clearObject(client, row.target_id, row.player_id);
  for (const hook of finishHooks) await hook(client, row);
}

/** Writes a new state; finishes the battle when it is over; schedules the next deadline otherwise. */
async function save(client: PoolClient, row: BattleRow, state: BattleState, deadline: Date | null): Promise<BattleRow> {
  const finished = state.result !== null;
  const { rows } = await client.query<BattleRow>(
    `UPDATE battles SET state = $2, turn_deadline = $3, status = $4, winner = $5,
       finished_at = CASE WHEN $4 = 'finished' THEN now() ELSE NULL END
     WHERE id = $1 RETURNING *`,
    [
      row.id,
      JSON.stringify(state),
      finished ? null : deadline,
      finished ? "finished" : "active",
      state.result?.winner ?? null,
    ],
  );
  const saved = rows[0] as BattleRow;
  if (finished) await finish(client, saved);
  else if (deadline && deadline.getTime() !== row.turn_deadline?.getTime()) {
    // Fire and forget: a slow or missing Redis must never hold a database transaction open.
    // A timer for a transaction that then rolls back is harmless: it finds nothing to do.
    void Promise.resolve()
      .then(() => scheduleDeadline(saved.id, deadline))
      .catch(() => undefined);
  }
  return saved;
}

async function lockBattle(client: PoolClient, battleId: string): Promise<BattleRow> {
  const { rows } = await client.query<BattleRow>("SELECT * FROM battles WHERE id = $1 FOR UPDATE", [battleId]);
  if (!rows[0]) throw new BattleError("not_found", "Такого бою немає.");
  return rows[0];
}

/**
 * Starts a battle against a lair. The player must stand near it now (the server checks its own record of
 * their cell); after that the battle goes on wherever they are. `quick` plays it to the end at once
 * with the player's strategy («Швидкий бій»).
 */
export async function startLairBattle(
  pool: Pool,
  playerId: string,
  lairId: string,
  options: { strategy?: StrategyId; quick?: boolean } = {},
  now = gameNow(),
): Promise<BattleRow> {
  const { timing, rules } = loadBattleConfig();
  const lair = await getLair(pool, lairId, now);
  if (!lair) throw new BattleError("not_found", "Такого лігва немає.");
  if (lair.cleared) throw new BattleError("already_cleared", "Це лігво вже зачистили.");

  const here = await getPlayerCell(pool, playerId);
  const age = here ? (Date.now() - here.updatedAt.getTime()) / 60_000 : Number.POSITIVE_INFINITY;
  if (!here || age > timing.startLocationMaxAgeMinutes) {
    throw new BattleError("location_required", "Спершу надішли своє місцезнаходження.");
  }
  let steps = Number.POSITIVE_INFINITY;
  try {
    steps = cellSteps(here.cell, lair.cell);
  } catch {
    // too far to measure
  }
  if (steps > timing.startMaxCellSteps) throw new BattleError("too_far", "Підійди ближче до лігва, щоб почати бій.");

  const strategy = options.strategy ?? "aggressive";
  if (!strategyIds.includes(strategy)) throw new BattleError("invalid_move", `Невідома стратегія ${strategy}.`);

  return withTransaction(pool, async (client) => {
    // One player's starts are serialised so the parallel-battle limit holds.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`battles:${playerId}`]);
    const active = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM battles WHERE player_id = $1 AND status = 'active'",
      [playerId],
    );
    // One battle per hero at once (at least the no-hero number).
    const limit = await playerBattleLimit(client, playerId);
    if ((active.rows[0]?.n ?? 0) >= limit) {
      throw new BattleError(
        "too_many_battles",
        limit > 1 ? `Усі ${limit} героїв уже ведуть бої.` : "Спершу закінчи поточний бій або візьми героя.",
      );
    }
    const id = (await client.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]?.id as string;
    const squad = await lockSquadForBattle(client, playerId, id);
    let hero: string | null;
    try {
      hero = await assignHero(client, playerId, id, now);
    } catch (error) {
      if (error instanceof HeroError) throw new BattleError("no_free_hero", error.message);
      throw error;
    }
    const leader = hero ? await heroForBattle(client, hero) : undefined;
    const player = await client.query<{ name: string }>("SELECT name FROM players WHERE id = $1", [playerId]);
    let state = createBattle(
      {
        sides: {
          a: { name: player.rows[0]?.name ?? "Гравець", units: squad, ...(leader ? { hero: leader } : {}) },
          b: lairSide(lair),
        },
        context: { terrain: lair.terrain },
      },
      randomInt(1, 2_147_483_647),
      rules,
      loadContent().abilities,
    );
    state = options.quick ? autoPlay(state, { a: strategy, b: "aggressive" }) : advanceOpponent(state);
    const deadline = state.result ? null : new Date(now + turnMs("lair"));
    const { rows } = await client.query<BattleRow>(
      `INSERT INTO battles (id, player_id, kind, target_id, strategy, state, turn_deadline, hero_id)
       VALUES ($1, $2, 'lair', $3, $4, $5, $6, $7) RETURNING *`,
      [id, playerId, lair.id, strategy, JSON.stringify(state), deadline, hero],
    );
    const row = rows[0] as BattleRow;
    return save(client, { ...row, turn_deadline: null }, state, deadline);
  });
}

/** The player's move. Strategy moves for missed deadlines are applied first. */
export async function submitMove(
  pool: Pool,
  playerId: string,
  battleId: string,
  action: BattleAction,
  now = gameNow(),
): Promise<BattleRow> {
  return withTransaction(pool, async (client) => {
    const row = await lockBattle(client, battleId);
    if (row.player_id !== playerId) throw new BattleError("not_yours", "Це не твій бій.");
    if (row.status === "finished") throw new BattleError("finished", "Бій уже закінчився.");
    const caught = catchUp(row, now);
    if (caught.state.result) {
      await save(client, row, caught.state, null);
      throw new BattleError("finished", "Поки тебе не було, бій закінчився.");
    }
    const unit = currentUnit(caught.state);
    if (!unit || unit.side !== PLAYER) throw new BattleError("not_your_turn", "Зараз не твій хід.");
    let state: BattleState;
    try {
      state = advanceOpponent(applyAction(caught.state, action));
    } catch (error) {
      if (error instanceof InvalidActionError) throw new BattleError("invalid_move", error.message);
      throw error;
    }
    return save(client, row, state, state.result ? null : new Date(now + turnMs(row.kind)));
  });
}

/** Applies missed deadlines (from a timer or a look) and returns the battle as it stands. */
export async function refreshBattle(pool: Pool, battleId: string, now = gameNow()): Promise<BattleRow> {
  return withTransaction(pool, async (client) => {
    const row = await lockBattle(client, battleId);
    if (row.status === "finished") return row;
    const caught = catchUp(row, now);
    if (caught.state === row.state) return row;
    return save(client, row, caught.state, caught.deadline);
  });
}

export async function getBattle(pool: Pool, playerId: string, battleId: string, now = gameNow()): Promise<BattleRow> {
  const row = await refreshBattle(pool, battleId, now);
  if (row.player_id !== playerId) throw new BattleError("not_yours", "Це не твій бій.");
  return row;
}

export async function listBattles(pool: Pool, playerId: string): Promise<BattleRow[]> {
  const { rows } = await pool.query<BattleRow>(
    "SELECT * FROM battles WHERE player_id = $1 ORDER BY created_at DESC LIMIT 20",
    [playerId],
  );
  return rows;
}
