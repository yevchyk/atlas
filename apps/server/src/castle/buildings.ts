import {
  type Amounts,
  type BuildingLevels,
  buildingStatuses,
  type CastleBuildingsView,
  type CastleTimeline,
  type Construction,
  cancelRefund,
  createRng,
  marketQuote,
  marketRate,
  type PlayerCard,
  planBuild,
  type RecruitOffer,
  type ResourceId,
  runCastle,
  type SiegeLoss,
  seedFromString,
  siegePlunder,
  splitWhole,
  type WalletChanges,
} from "@atlas/shared";
import { grantCard } from "../cards/service";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { notePrinted, playerCreatureInfo, playerRecruitRateChanges, playerRecruitRates } from "../ugc/creatures";
import { takePrintNumber } from "../ugc/winners";
import { loadCastleRules } from "./config";
import { CastleError } from "./errors";

interface CastleRow {
  id: string;
  faction: string;
  cell: string;
  stored: Amounts;
  recruits: Record<string, number>;
  accrued_at: Date;
  damaged: string[];
  debuff_until: Date | null;
  shield_until: Date | null;
}

interface ConstructionRow {
  id: string;
  building: string;
  level: number;
  cost: WalletChanges;
  started_at: Date;
  finishes_at: Date;
}

const toConstruction = (row: ConstructionRow): Construction => ({
  building: row.building,
  level: row.level,
  startedAt: row.started_at.getTime(),
  finishesAt: row.finishes_at.getTime(),
});

const castleColumns = "id, faction, cell, stored, recruits, accrued_at, damaged, debuff_until, shield_until";

async function findCastle(db: Pool | PoolClient, playerId: string, lock: boolean): Promise<CastleRow> {
  const { rows } = await db.query<CastleRow>(
    `SELECT ${castleColumns} FROM castles WHERE owner_id = $1${lock ? " FOR UPDATE" : ""}`,
    [playerId],
  );
  const castle = rows[0];
  if (!castle) throw new CastleError("no_castle", "Спершу заклади замок.");
  return castle;
}

async function readState(db: Pool | PoolClient, castleId: string) {
  const levels = await db.query<{ building: string; level: number }>(
    "SELECT building, level FROM castle_buildings WHERE castle_id = $1",
    [castleId],
  );
  const queue = await db.query<ConstructionRow>(
    "SELECT id, building, level, cost, started_at, finishes_at FROM castle_construction WHERE castle_id = $1",
    [castleId],
  );
  return {
    levels: Object.fromEntries(levels.rows.map((r) => [r.building, r.level])) as BuildingLevels,
    rows: queue.rows,
  };
}

/** Replays the castle from its last saved moment to `now`: finished constructions and income. Pure read. */
async function timeline(db: Pool | PoolClient, castle: CastleRow, now: number) {
  const state = await readState(db, castle.id);
  const run = runCastle({
    all: loadContent().buildings,
    levels: state.levels,
    queue: state.rows.map(toConstruction),
    stored: castle.stored,
    recruits: castle.recruits,
    accruedAt: castle.accrued_at.getTime(),
    now,
    baseStorage: loadCastleRules().income.baseStorage,
    growth: loadCastleRules().recruit,
    damaged: castle.damaged,
    debuff: castle.debuff_until
      ? { until: castle.debuff_until.getTime(), share: loadCastleRules().siege.consequences.debuffShare }
      : null,
    extraRecruitRates: (working, at) => playerRecruitRates(castle.faction, working, loadContent().buildings, at),
    extraRateChanges: playerRecruitRateChanges(castle.faction),
  });
  const running = new Set(run.running.map((item) => item.building));
  return { run, rows: state.rows.filter((r) => running.has(r.building)) };
}

/**
 * Saves the castle as of `now`: folds finished constructions into the levels and the income into
 * `stored`. Run with the castle row locked, before any change, so every change starts from the truth.
 */
async function settle(client: PoolClient, castle: CastleRow, now: number) {
  const { run, rows } = await timeline(client, castle, now);
  for (const done of run.finished) {
    await client.query(
      `INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, $2, $3)
       ON CONFLICT (castle_id, building) DO UPDATE SET level = GREATEST(castle_buildings.level, EXCLUDED.level)`,
      [castle.id, done.building, done.level],
    );
    await client.query("DELETE FROM castle_construction WHERE castle_id = $1 AND building = $2", [
      castle.id,
      done.building,
    ]);
  }
  // GREATEST: a dev clock wound back must not let the same hours pay twice.
  await client.query(
    "UPDATE castles SET stored = $2, recruits = $3, accrued_at = GREATEST(accrued_at, $4) WHERE id = $1",
    [castle.id, JSON.stringify(run.stored), JSON.stringify(run.recruits), new Date(now)],
  );
  return {
    levels: run.levels,
    working: run.working,
    running: run.running,
    rows,
    stored: run.stored,
    recruits: run.recruits,
    recruitRates: run.recruitRates,
  };
}

/** Gives a new castle its starting buildings (content/castle/rules.json). */
export async function grantStartingBuildings(client: PoolClient, castleId: string): Promise<void> {
  for (const [building, level] of Object.entries(loadCastleRules().startingBuildings)) {
    await client.query(
      "INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [castleId, building, level],
    );
  }
}

function recruitOffers(run: CastleTimeline): RecruitOffer[] {
  const { creatureById } = loadContent();
  const { cost } = loadCastleRules().recruit;
  return Object.entries(run.recruitRates).map(([id, perWeek]) => {
    const creature = creatureById.get(id);
    const rarity = creature?.rarity ?? "common";
    const player = playerCreatureInfo(id);
    return {
      ...(player ? { author: player.creature.author } : {}),
      ...(player?.winner ? { printLeft: player.winner.printRun - player.winner.printed } : {}),
      creature: id,
      name: creature?.name ?? id,
      rarity,
      available: Math.floor((run.recruits[id] ?? 0) + 1e-9),
      perWeek,
      cap: run.recruitCaps[id] ?? 0,
      cost: { ...(cost[rarity] ?? {}) },
    };
  });
}

function toView(castle: CastleRow, run: CastleTimeline, now: number): CastleBuildingsView {
  const statuses = buildingStatuses(
    castle.faction,
    loadContent().buildings,
    run.levels,
    run.running,
    loadCastleRules().construction,
  );
  return {
    now: new Date(now).toISOString(),
    levels: run.levels,
    buildings: statuses.map((status) => ({
      ...status,
      ...(castle.damaged.includes(status.id) ? { damaged: true, repairCost: repairCost(status.id, run.levels) } : {}),
    })),
    income: {
      stored: run.stored,
      ready: splitWhole(run.stored).whole,
      perDay: run.income,
      caps: run.caps,
      fullAt: run.fullAt === null ? null : new Date(run.fullAt).toISOString(),
    },
    recruits: recruitOffers(run),
    market: { rate: marketRate(loadContent().buildings, run.working), values: loadCastleRules().market.values },
    siege: {
      debuffUntil:
        castle.debuff_until && castle.debuff_until.getTime() > now ? castle.debuff_until.toISOString() : null,
      shieldUntil:
        castle.shield_until && castle.shield_until.getTime() > now ? castle.shield_until.toISOString() : null,
    },
  };
}

/** A repair costs the repair share of the building's current level, rounded up. */
function repairCost(buildingId: string, levels: BuildingLevels): WalletChanges {
  const building = loadContent().buildings.find((b) => b.id === buildingId);
  const level = building?.levels[(levels[buildingId] ?? 1) - 1];
  const share = loadCastleRules().siege.consequences.repairShare;
  const cost: WalletChanges = {};
  for (const [resource, amount] of Object.entries(level?.cost ?? {}) as Array<[ResourceId, number]>) {
    const due = Math.ceil(amount * share);
    if (due > 0) cost[resource] = due;
  }
  return cost;
}

/** The castle's buildings and income as of `now`, computed lazily: nothing has to run in between. */
export async function getCastleBuildings(pool: Pool, playerId: string, now = gameNow()): Promise<CastleBuildingsView> {
  const castle = await findCastle(pool, playerId, false);
  const { run } = await timeline(pool, castle, now);
  return toView(castle, run, now);
}

const problemMessages = {
  unknown_building: "У твоєму замку такої будівлі немає.",
  max_level: "Будівля вже найвищого рівня.",
  requirements: "Спершу треба звести інші будівлі.",
  busy: "Будівельники зайняті: дочекайся, поки закінчать.",
  already_building: "Ця будівля вже будується.",
} as const;

export class BuildingError extends Error {
  constructor(
    public readonly code:
      | keyof typeof problemMessages
      | "insufficient_resources"
      | "not_building"
      | "not_recruitable"
      | "none_available"
      | "no_market"
      | "too_little"
      | "not_damaged",
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/**
 * Starts the next level of a building: pays for it and sets the finish time. Asking again while the
 * same level is under way changes nothing and charges nothing.
 */
export async function startBuilding(
  pool: Pool,
  playerId: string,
  buildingId: string,
  now = gameNow(),
): Promise<CastleBuildingsView> {
  const rules = loadCastleRules();
  if (rules.construction.requiresPresence) {
    const castle = await findCastle(pool, playerId, false);
    const problem = await presenceProblem(pool, playerId, castle.cell, {
      maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
      maxSteps: rules.construction.presenceMaxCellSteps,
    });
    if (problem === "location_required") throw new CastleError(problem, "Спершу надішли своє місцезнаходження.");
    if (problem === "too_far") throw new CastleError(problem, "Будувати можна лише біля замку.");
  }

  await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    const state = await settle(client, castle, now);
    const check = planBuild(
      buildingId,
      castle.faction,
      loadContent().buildings,
      state.levels,
      state.running,
      rules.construction,
    );
    if (check.problem === "already_building") return;
    if (check.problem !== null) {
      const code = check.problem;
      throw new BuildingError(code, problemMessages[code], check.missing ? { missing: check.missing } : undefined);
    }
    const { plan } = check;
    const finishesAt = now + plan.minutes * 60_000;
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO castle_construction (castle_id, building, level, cost, started_at, finishes_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [castle.id, plan.building, plan.level, JSON.stringify(plan.cost), new Date(now), new Date(finishesAt)],
    );
    const id = rows[0]?.id as string;
    const debit = Object.fromEntries(
      Object.entries(plan.cost)
        .filter(([, amount]) => (amount ?? 0) > 0)
        .map(([resource, amount]) => [resource, -(amount ?? 0)]),
    );
    if (Object.keys(debit).length > 0) {
      try {
        await changeWalletInTransaction(client, playerId, debit, {
          reason: "building",
          ref: `castle:${castle.id}:${plan.building}:${plan.level}`,
          idempotencyKey: `build:${id}`,
        });
      } catch (error) {
        const missing = (error as { missing?: unknown }).missing;
        if (missing) throw new BuildingError("insufficient_resources", "Не вистачає ресурсів.", { missing });
        throw error;
      }
    }
    // A level that takes no time is built at once.
    if (plan.minutes === 0) await settle(client, castle, now);
  });
  return getCastleBuildings(pool, playerId, now);
}

/** Stops a construction and gives back the refund share of what it cost. */
export async function cancelBuilding(
  pool: Pool,
  playerId: string,
  buildingId: string,
  now = gameNow(),
): Promise<{ refund: WalletChanges; castle: CastleBuildingsView }> {
  const refund = await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    const state = await settle(client, castle, now);
    const row = state.rows.find((r) => r.building === buildingId);
    if (!row) throw new BuildingError("not_building", "Ця будівля зараз не будується.");
    await client.query("DELETE FROM castle_construction WHERE id = $1", [row.id]);
    const back = cancelRefund(row.cost, loadCastleRules().construction.cancelRefundShare);
    if (Object.keys(back).length > 0) {
      await changeWalletInTransaction(client, playerId, back, {
        reason: "building",
        ref: `castle:${castle.id}:${row.building}:${row.level}:cancel`,
        idempotencyKey: `build-cancel:${row.id}`,
      });
    }
    return back;
  });
  return { refund, castle: await getCastleBuildings(pool, playerId, now) };
}

/** Moves the whole units of the castle's income into the wallet. Fractions stay and keep growing. */
export async function collectCastleIncome(
  pool: Pool,
  playerId: string,
  now = gameNow(),
): Promise<{ collected: Amounts; castle: CastleBuildingsView }> {
  const rules = loadCastleRules();
  if (rules.income.collectRequiresPresence) {
    const castle = await findCastle(pool, playerId, false);
    const problem = await presenceProblem(pool, playerId, castle.cell, {
      maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
      maxSteps: rules.income.collectMaxCellSteps,
    });
    if (problem === "location_required") throw new CastleError(problem, "Спершу надішли своє місцезнаходження.");
    if (problem === "too_far") throw new CastleError(problem, "Дохід забирають біля замку.");
  }
  const collected = await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    const { stored } = await settle(client, castle, now);
    const { whole, remainder } = splitWhole(stored);
    if (Object.keys(whole).length === 0) return {};
    await changeWalletInTransaction(client, playerId, whole as WalletChanges, {
      reason: "castle_income",
      ref: `castle:${castle.id}`,
      idempotencyKey: `castle-income:${castle.id}:${now}`,
    });
    await client.query("UPDATE castles SET stored = $2 WHERE id = $1", [castle.id, JSON.stringify(remainder)]);
    return whole;
  });
  return { collected, castle: await getCastleBuildings(pool, playerId, now) };
}

/**
 * Recruits one permanent card of `creatureId` in the castle: one of the cards its dwellings have made
 * available, for the price of the creature's rarity. Two clicks recruit two cards only if two are there.
 */
export async function recruitCard(
  pool: Pool,
  playerId: string,
  creatureId: string,
  now = gameNow(),
): Promise<{ card: PlayerCard; castle: CastleBuildingsView }> {
  const rules = loadCastleRules();
  if (rules.recruit.requiresPresence) {
    const castle = await findCastle(pool, playerId, false);
    const problem = await presenceProblem(pool, playerId, castle.cell, {
      maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
      maxSteps: rules.recruit.presenceMaxCellSteps,
    });
    if (problem === "location_required") throw new CastleError(problem, "Спершу надішли своє місцезнаходження.");
    if (problem === "too_far") throw new CastleError(problem, "Наймати можна лише в замку.");
  }
  let printed: number | null = null;
  const card = await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    const state = await settle(client, castle, now);
    const rates = state.recruitRates;
    if (!(rates[creatureId] && rates[creatureId] > 0)) {
      throw new BuildingError("not_recruitable", "Жодне житло твого замку не наймає цю істоту.");
    }
    const waiting = state.recruits[creatureId] ?? 0;
    if (waiting < 1 - 1e-9) {
      throw new BuildingError("none_available", "Цього тижня більше немає кого наймати. Зачекай на приріст.");
    }
    const creature = loadContent().creatureById.get(creatureId);
    const price = rules.recruit.cost[creature?.rarity ?? "common"] ?? {};
    const card = await grantCard(client, playerId, creatureId, "permanent");
    // Season winners come in a numbered, limited print run.
    if (playerCreatureInfo(creatureId)?.winner) {
      const number = await takePrintNumber(client, creatureId);
      if (number === null) throw new BuildingError("none_available", "Тираж цієї картки-переможця вичерпано.");
      await client.query("UPDATE player_cards SET print_number = $2 WHERE id = $1", [card.id, number]);
      card.printNumber = number;
      printed = number;
    }
    const debit = Object.fromEntries(
      Object.entries(price)
        .filter(([, amount]) => (amount ?? 0) > 0)
        .map(([resource, amount]) => [resource, -(amount ?? 0)]),
    );
    if (Object.keys(debit).length > 0) {
      try {
        await changeWalletInTransaction(client, playerId, debit, {
          reason: "recruit",
          ref: `card:${card.id}`,
          idempotencyKey: `recruit:${card.id}`,
        });
      } catch (error) {
        const missing = (error as { missing?: unknown }).missing;
        if (missing) throw new BuildingError("insufficient_resources", "Не вистачає ресурсів.", { missing });
        throw error;
      }
    }
    await client.query("UPDATE castles SET recruits = $2 WHERE id = $1", [
      castle.id,
      JSON.stringify({ ...state.recruits, [creatureId]: waiting - 1 }),
    ]);
    return card;
  });
  // Committed: the offer shows the copies left from now on, without waiting for a full refresh.
  if (printed !== null) notePrinted(creatureId, printed);
  return { card, castle: await getCastleBuildings(pool, playerId, now) };
}

/**
 * Exchanges resources with the game at the castle market: gives `amount` of `give`, gets what
 * `marketQuote` says of `take`. The same `requestId` sent twice exchanges once.
 */
export async function tradeAtMarket(
  pool: Pool,
  playerId: string,
  trade: { give: ResourceId; amount: number; take: ResourceId; requestId?: string },
  now = gameNow(),
): Promise<{ gave: WalletChanges; got: WalletChanges; castle: CastleBuildingsView }> {
  const { give, amount, take } = trade;
  const got = await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    const state = await settle(client, castle, now);
    const rate = marketRate(loadContent().buildings, state.working);
    if (rate <= 0) throw new BuildingError("no_market", "Спершу збудуй ринок.");
    const received = marketQuote(loadCastleRules().market.values, rate, give, amount, take);
    if (received < 1) {
      throw new BuildingError("too_little", "За таку кількість ринок не дасть жодної одиниці. Віддай більше.");
    }
    try {
      await changeWalletInTransaction(
        client,
        playerId,
        { [give]: -amount, [take]: received },
        {
          reason: "market",
          ref: `castle:${castle.id}:market`,
          idempotencyKey: trade.requestId ? `market:${castle.id}:${trade.requestId}` : undefined,
        },
      );
    } catch (error) {
      const missing = (error as { missing?: unknown }).missing;
      if (missing) throw new BuildingError("insufficient_resources", "Не вистачає ресурсів.", { missing });
      throw error;
    }
    return received;
  });
  return { gave: { [give]: amount }, got: { [take]: got }, castle: await getCastleBuildings(pool, playerId, now) };
}

/** Repairs a building damaged in a siege, for the repair share of its level's cost. */
export async function repairBuilding(
  pool: Pool,
  playerId: string,
  buildingId: string,
  now = gameNow(),
): Promise<CastleBuildingsView> {
  await withTransaction(pool, async (client) => {
    const castle = await findCastle(client, playerId, true);
    if (!castle.damaged.includes(buildingId)) throw new BuildingError("not_damaged", "Ця будівля не пошкоджена.");
    const state = await settle(client, castle, now);
    const cost = repairCost(buildingId, state.levels);
    if (Object.keys(cost).length > 0) {
      try {
        await changeWalletInTransaction(
          client,
          playerId,
          Object.fromEntries(Object.entries(cost).map(([resource, amount]) => [resource, -(amount ?? 0)])),
          {
            reason: "repair",
            ref: `castle:${castle.id}:${buildingId}`,
            idempotencyKey: `repair:${castle.id}:${buildingId}:${now}`,
          },
        );
      } catch (error) {
        const missing = (error as { missing?: unknown }).missing;
        if (missing) throw new BuildingError("insufficient_resources", "Не вистачає ресурсів на ремонт.", { missing });
        throw error;
      }
    }
    await client.query("UPDATE castles SET damaged = $2 WHERE id = $1", [
      castle.id,
      JSON.stringify(castle.damaged.filter((id) => id !== buildingId)),
    ]);
  });
  return getCastleBuildings(pool, playerId, now);
}

/**
 * What a lost siege does to a castle (issue C9), once per battle: the attacker takes the plunder share
 * of what is stored; a few working buildings get damaged; income runs weaker for a while; then a
 * shield keeps further sieges off. The castle is never destroyed.
 */
export async function applySiegeLoss(
  client: PoolClient,
  castleId: string,
  attackerId: string,
  battleId: string,
  now = gameNow(),
): Promise<SiegeLoss | null> {
  const claimed = await client.query(
    "INSERT INTO siege_results (battle_id, castle_id, attacker_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
    [battleId, castleId, attackerId],
  );
  if (claimed.rowCount === 0) return null;
  const rules = loadCastleRules().siege;
  const { rows } = await client.query<CastleRow>(`SELECT ${castleColumns} FROM castles WHERE id = $1 FOR UPDATE`, [
    castleId,
  ]);
  const castle = rows[0];
  if (!castle) return null;
  const state = await settle(client, castle, now);

  const plunder = siegePlunder(state.stored, rules);
  if (Object.keys(plunder).length > 0) {
    const left = { ...state.stored };
    for (const [resource, amount] of Object.entries(plunder) as Array<[ResourceId, number]>) {
      left[resource] = Math.max(0, (left[resource] ?? 0) - amount);
    }
    await client.query("UPDATE castles SET stored = $2 WHERE id = $1", [castleId, JSON.stringify(left)]);
    await changeWalletInTransaction(client, attackerId, plunder, {
      reason: "plunder",
      ref: `battle:${battleId}`,
      idempotencyKey: `plunder:${battleId}`,
    });
  }

  // Which working buildings fall: drawn with the battle's id as the seed, so it is the same on a retry.
  const candidates = Object.entries(state.levels)
    .filter(([id, level]) => level > 0 && !castle.damaged.includes(id) && !rules.consequences.neverDamaged.includes(id))
    .map(([id]) => id)
    .sort();
  const rng = createRng(seedFromString(`siege:${battleId}`));
  const damaged: string[] = [];
  while (damaged.length < rules.consequences.damagedBuildings && candidates.length > 0) {
    damaged.push(candidates.splice(Math.floor(rng.next() * candidates.length), 1)[0] as string);
  }
  const debuffUntil = new Date(now + rules.consequences.debuffHours * 3_600_000);
  const shieldUntil = new Date(debuffUntil.getTime() + rules.consequences.shieldDays * 86_400_000);
  await client.query("UPDATE castles SET damaged = $2, debuff_until = $3, shield_until = $4 WHERE id = $1", [
    castleId,
    JSON.stringify([...castle.damaged, ...damaged]),
    debuffUntil,
    shieldUntil,
  ]);
  await client.query("UPDATE siege_results SET plunder = $2, damaged = $3 WHERE battle_id = $1", [
    battleId,
    JSON.stringify(plunder),
    JSON.stringify(damaged),
  ]);
  return { plunder, damaged, debuffUntil: debuffUntil.toISOString(), shieldUntil: shieldUntil.toISOString() };
}
