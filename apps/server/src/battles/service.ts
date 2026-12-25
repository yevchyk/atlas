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
  type UnitInput,
  unitFromCreature,
} from "@atlas/battle";
import {
  type BuildingLevels,
  castleStorage,
  cellCenter,
  cellSteps,
  distanceMeters,
  plunderCeiling,
  type ResourceId,
  type SiegePreview,
  type SiegeProblem,
  type SquadSlot,
  settleConstruction,
  siegeEngineCost,
} from "@atlas/shared";
import {
  CardError,
  lockCardJobs,
  lockCardsForBattle,
  lockSquadForBattle,
  playerLevel,
  releaseCardsAfterBattle,
} from "../cards/service";
import { applySiegeLoss } from "../castle/buildings";
import { loadCastleRules } from "../castle/config";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, getBalances } from "../economy/wallet";
import { assignHero, HeroError, heroForBattle, playerBattleLimit, releaseHero } from "../heroes/service";
import { loadReach } from "../location/reach";
import { getPlayerCell } from "../location/store";
import { clearedObjectIds, clearObject, getLair, lairSide } from "../world/lairs";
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
      | "own_castle"
      | "level_too_low"
      | "under_siege"
      | "shielded"
      | "insufficient_resources"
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
/** Prefix of a castle defender's card ids in a siege, so they never clash with the attacker's. */
const DEFENDER = "d:";

const turnMs = (kind: BattleKind) => loadBattleConfig().timing.turnSeconds[kind] * 1000;

/** Plays the side the server controls (the lair) until it is the player's turn or the battle is over. */
/** How the side that is not the player plays: lairs attack; a castle's defenders follow the siege rules. */
function opponentStrategy(kind: BattleKind): StrategyId {
  return kind === "siege" ? loadCastleRules().siege.defenderStrategy : "aggressive";
}

function advanceOpponent(state: BattleState, strategy: StrategyId = "aggressive"): BattleState {
  let current = state;
  for (let guard = 0; guard < 10_000; guard++) {
    const unit = currentUnit(current);
    if (!unit || unit.side === PLAYER) return current;
    current = applyAction(current, chooseAction(current, strategy));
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
    state = advanceOpponent(applyAction(state, chooseAction(state, row.strategy)), opponentStrategy(row.kind));
    deadline += turnMs(row.kind);
  }
  return { state, deadline: state.result ? null : deadline === null ? null : new Date(deadline) };
}

async function finish(client: PoolClient, row: BattleRow): Promise<void> {
  const state = row.state;
  // Cards of both sides (a castle's defenders fight under a "d:" prefix); lairs and militia are not cards.
  const survivors = new Map<string, number>();
  for (const unit of Object.values(state.units)) {
    survivors.set(unit.id.startsWith(DEFENDER) ? unit.id.slice(DEFENDER.length) : unit.id, aliveCount(unit));
  }
  await releaseCardsAfterBattle(client, row.id, survivors);
  // A hero whose battle is lost (not a draw) is out for a while.
  await releaseHero(client, row.id, state.result?.winner === "b");
  if (row.kind === "lair" && state.result?.winner === PLAYER) await clearObject(client, row.target_id, row.player_id);
  if (row.kind === "siege" && state.result?.winner === PLAYER) {
    await applySiegeLoss(client, row.target_id, row.player_id, row.id);
  }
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
    throw new BattleError("location_required", "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  }
  let steps = Number.POSITIVE_INFINITY;
  try {
    steps = cellSteps(here.cell, lair.cell);
  } catch {
    // too far to measure
  }
  if (steps > loadReach().cellSteps) throw new BattleError("too_far", "Підійди ближче до лігва, щоб почати бій.");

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
    // Somebody may have beaten it while this start was waiting for the ones before it.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lair:${lair.id}`]);
    if ((await clearedObjectIds(client, [lair.id])).size > 0) {
      throw new BattleError("already_cleared", "Це лігво вже зачистили.");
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
      state = advanceOpponent(applyAction(caught.state, action), opponentStrategy(row.kind));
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

// ---------------------------------------------------------------------------------------------------
// Sieges (issue C8)

interface SiegeTarget {
  id: string;
  owner_id: string;
  owner_name: string;
  faction: string;
  lat: number;
  lng: number;
  garrison: SquadSlot[];
}

async function findSiegeTarget(db: Pool | PoolClient, castleId: string): Promise<SiegeTarget | null> {
  const { rows } = await db.query<SiegeTarget>(
    `SELECT c.id, c.owner_id, p.name AS owner_name, c.faction, ST_Y(c.public_location) AS lat,
            ST_X(c.public_location) AS lng, c.garrison
     FROM castles c JOIN players p ON p.id = c.owner_id WHERE c.id = $1`,
    [castleId],
  );
  return rows[0] ?? null;
}

/** Whether anybody stands at the walls now, in a battle of either kind. */
export async function isBesieged(db: Pool | PoolClient, castleId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM battles WHERE kind = 'siege' AND target_id = $1 AND status = 'active'
     UNION ALL
     SELECT 1 FROM field_battles WHERE kind = 'siege' AND target = $1 AND status = 'active' LIMIT 1`,
    [castleId],
  );
  return (rowCount ?? 0) > 0;
}

/** A castle's building levels as of `now` (finished constructions count, lazily). */
export async function castleLevels(db: Pool | PoolClient, castleId: string, now: number): Promise<BuildingLevels> {
  const levels = await db.query<{ building: string; level: number }>(
    "SELECT building, level FROM castle_buildings WHERE castle_id = $1",
    [castleId],
  );
  const queue = await db.query<{ building: string; level: number; started_at: Date; finishes_at: Date }>(
    "SELECT building, level, started_at, finishes_at FROM castle_construction WHERE castle_id = $1",
    [castleId],
  );
  return settleConstruction(
    Object.fromEntries(levels.rows.map((r) => [r.building, r.level])),
    queue.rows.map((r) => ({
      building: r.building,
      level: r.level,
      startedAt: r.started_at.getTime(),
      finishesAt: r.finishes_at.getTime(),
    })),
    now,
  ).levels;
}

/**
 * What a siege of `castleId` would cost the player and what stands in the way, without changing
 * anything. The same checks guard `startSiege`.
 */
export async function previewSiege(
  db: Pool | PoolClient,
  playerId: string,
  castleId: string,
  now = gameNow(),
): Promise<SiegePreview> {
  const rules = loadCastleRules();
  const target = await findSiegeTarget(db, castleId);
  if (!target) return { castleId, defenderLevel: 0, cost: {}, distance: null, problems: ["not_found"] };
  const problems: SiegeProblem[] = [];
  if (target.owner_id === playerId) problems.push("own_castle");

  const [attackerLevel, defenderLevel] = await Promise.all([
    playerLevel(db, playerId),
    playerLevel(db, target.owner_id),
  ]);
  if (attackerLevel < rules.siege.minPlayerLevel) problems.push("level_too_low");

  const caps = castleStorage(loadContent().buildings, await castleLevels(db, castleId, now), rules.income.baseStorage);
  const cost = siegeEngineCost(
    attackerLevel,
    defenderLevel,
    plunderCeiling(caps, rules.market.values, rules.siege),
    rules.market.values,
    rules.siege,
  );

  // From within the radius of the castle's public point; the player's fresh cell is all we know.
  const here = await getPlayerCell(db as Pool, playerId);
  const age = here ? (Date.now() - here.updatedAt.getTime()) / 60_000 : Number.POSITIVE_INFINITY;
  let distance: number | null = null;
  if (!here || age > rules.presence.maxLocationAgeMinutes) problems.push("location_required");
  else {
    distance = Math.round(distanceMeters(cellCenter(here.cell), target));
    if (distance > rules.siege.radiusMeters) problems.push("too_far");
  }

  if (await isBesieged(db, castleId)) problems.push("under_siege");
  const shield = await db.query<{ shield_until: Date | null }>("SELECT shield_until FROM castles WHERE id = $1", [
    castleId,
  ]);
  const shieldUntil = shield.rows[0]?.shield_until?.getTime() ?? 0;
  if (shieldUntil > now) problems.push("shielded");

  const active = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM battles WHERE player_id = $1 AND status = 'active'",
    [playerId],
  );
  if ((active.rows[0]?.n ?? 0) >= (await playerBattleLimit(db, playerId))) problems.push("too_many_battles");

  const balances = await getBalances(db as Pool, playerId);
  if (Object.entries(cost).some(([resource, amount]) => (balances[resource as ResourceId] ?? 0) < (amount ?? 0))) {
    problems.push("insufficient_resources");
  }
  return { castleId, defenderLevel, cost, distance, problems };
}

export const siegeMessages: Record<SiegeProblem, string> = {
  not_found: "Такого замку немає.",
  own_castle: "Це твій замок.",
  level_too_low: `Облоги відкриваються з ${loadCastleRules().siege.minPlayerLevel} рівня.`,
  location_required: "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.",
  too_far: "Облогу починають ближче до замку.",
  under_siege: "Цей замок уже в облозі.",
  shielded: "Замок під захисним щитом після недавньої облоги.",
  too_many_battles: "Усі твої герої вже ведуть бої.",
  insufficient_resources: "Не вистачає ресурсів на облогові машини.",
};

/**
 * Besieges a castle: pays for the siege engines and starts a siege battle against its garrison
 * (or militia if no garrison card can fight). The defenders play by the siege strategy; the attacker
 * has up to a day per move (content/battle/timing.json).
 */
export async function startSiege(
  pool: Pool,
  playerId: string,
  castleId: string,
  options: { strategy?: StrategyId; quick?: boolean } = {},
  now = gameNow(),
): Promise<BattleRow> {
  const rules = loadCastleRules();
  const strategy = options.strategy ?? "aggressive";
  if (!strategyIds.includes(strategy)) throw new BattleError("invalid_move", `Невідома стратегія ${strategy}.`);

  return withTransaction(pool, async (client) => {
    // One siege start at a time per castle and per attacker.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`siege:${castleId}`]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`battles:${playerId}`]);
    const preview = await previewSiege(client, playerId, castleId, now);
    const blocking = preview.problems.filter((p) => p !== "insufficient_resources");
    const first = blocking[0];
    if (first) {
      const code = first === "not_found" ? "not_found" : first;
      throw new BattleError(code, siegeMessages[first]);
    }
    const target = (await findSiegeTarget(client, castleId)) as SiegeTarget;
    // Both sides at once and always in the same order, so two players who besiege each other do not wait forever.
    await lockCardJobs(client, playerId, target.owner_id);

    const id = (await client.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]?.id as string;
    try {
      await changeWalletInTransaction(
        client,
        playerId,
        Object.fromEntries(Object.entries(preview.cost).map(([resource, amount]) => [resource, -(amount ?? 0)])),
        { reason: "siege", ref: `battle:${id}`, idempotencyKey: `siege:${id}` },
      );
    } catch (error) {
      if ((error as { missing?: unknown }).missing) {
        throw new BattleError("insufficient_resources", siegeMessages.insufficient_resources);
      }
      throw error;
    }

    const squad = await lockSquadForBattle(client, playerId, id);
    let hero: string | null;
    try {
      hero = await assignHero(client, playerId, id, now);
    } catch (error) {
      if (error instanceof HeroError) throw new BattleError("no_free_hero", error.message);
      throw error;
    }
    const leader = hero ? await heroForBattle(client, hero) : undefined;
    const defenders = await lockDefenders(client, target, id, now);
    const player = await client.query<{ name: string }>("SELECT name FROM players WHERE id = $1", [playerId]);

    let state = createBattle(
      {
        sides: {
          a: { name: player.rows[0]?.name ?? "Гравець", units: squad, ...(leader ? { hero: leader } : {}) },
          b: { name: `Замок · ${target.owner_name}`, units: defenders },
        },
      },
      randomInt(1, 2_147_483_647),
      loadBattleConfig().rules,
      loadContent().abilities,
    );
    const defence = rules.siege.defenderStrategy;
    state = options.quick ? autoPlay(state, { a: strategy, b: defence }) : advanceOpponent(state, defence);
    const deadline = state.result ? null : new Date(now + turnMs("siege"));
    const { rows } = await client.query<BattleRow>(
      `INSERT INTO battles (id, player_id, kind, target_id, strategy, state, turn_deadline, hero_id)
       VALUES ($1, $2, 'siege', $3, $4, $5, $6, $7) RETURNING *`,
      [id, playerId, castleId, strategy, JSON.stringify(state), deadline, hero],
    );
    return save(client, { ...(rows[0] as BattleRow), turn_deadline: null }, state, deadline);
  });
}

/**
 * The castle's defenders: the garrison cards that can fight now (not in another battle, not all
 * wounded), under the defender prefix; militia when none can.
 */
async function lockDefenders(
  client: PoolClient,
  target: SiegeTarget,
  battleId: string,
  now: number,
): Promise<UnitInput[]> {
  const rules = loadCastleRules();
  // Only cards that are still there, free and not heroes; the all-wounded ones drop out below.
  const free = await client.query<{ id: string }>(
    `SELECT id FROM player_cards WHERE player_id = $1 AND id = ANY($2::uuid[]) AND lost_at IS NULL
       AND battle_id IS NULL AND NOT EXISTS (SELECT 1 FROM heroes h WHERE h.card_id = player_cards.id)`,
    [target.owner_id, target.garrison.map((slot) => slot.cardId)],
  );
  const freeIds = new Set(free.rows.map((row) => row.id));
  let slots = target.garrison.filter((slot) => freeIds.has(slot.cardId));
  for (let attempt = 0; attempt < 3 && slots.length > 0; attempt++) {
    try {
      return await lockCardsForBattle(client, target.owner_id, slots, battleId, DEFENDER);
    } catch (error) {
      if (!(error instanceof CardError)) throw error;
      // Drop the cards that cannot fight (busy, all wounded, gone) and try with the rest.
      const bad = new Set(error.problems ?? []);
      const kept = slots.filter((slot) => !bad.has(slot.cardId));
      if (kept.length === slots.length) break;
      slots = kept;
    }
  }
  const townHall = (await castleLevels(client, target.id, now))["town-hall"] ?? 1;
  const creature = loadContent().creatureById.get(rules.siege.militia.creature);
  if (!creature) throw new Error(`militia creature ${rules.siege.militia.creature} is not in content`);
  return [
    unitFromCreature(creature, {
      id: "militia-0",
      count: rules.siege.militia.perTownHallLevel * Math.max(1, townHall),
      row: "front",
      slot: 1,
      temporary: false,
    }),
  ];
}
