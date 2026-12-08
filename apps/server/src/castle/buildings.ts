import {
  type BuildingLevels,
  type BuildingStatus,
  buildingStatuses,
  type Construction,
  cancelRefund,
  planBuild,
  settleConstruction,
  type WalletChanges,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { loadCastleRules } from "./config";
import { CastleError } from "./errors";

interface CastleRow {
  id: string;
  faction: string;
  cell: string;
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

async function findCastle(db: Pool | PoolClient, playerId: string, lock: boolean): Promise<CastleRow> {
  const { rows } = await db.query<CastleRow>(
    `SELECT id, faction, cell FROM castles WHERE owner_id = $1${lock ? " FOR UPDATE" : ""}`,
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

/** Folds constructions whose time is up into the building levels. Run with the castle row locked. */
async function settle(client: PoolClient, castleId: string, now: number) {
  const state = await readState(client, castleId);
  const settled = settleConstruction(state.levels, state.rows.map(toConstruction), now);
  for (const done of settled.finished) {
    await client.query(
      `INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, $2, $3)
       ON CONFLICT (castle_id, building) DO UPDATE SET level = GREATEST(castle_buildings.level, EXCLUDED.level)`,
      [castleId, done.building, done.level],
    );
    await client.query("DELETE FROM castle_construction WHERE castle_id = $1 AND building = $2", [
      castleId,
      done.building,
    ]);
  }
  const running = new Set(settled.running.map((item) => item.building));
  return { levels: settled.levels, running: settled.running, rows: state.rows.filter((r) => running.has(r.building)) };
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

export interface CastleBuildingsView {
  now: string;
  levels: BuildingLevels;
  buildings: BuildingStatus[];
}

/** The castle's buildings as of `now`: finished constructions count as built even before anyone looked. */
export async function getCastleBuildings(pool: Pool, playerId: string, now = gameNow()): Promise<CastleBuildingsView> {
  const castle = await findCastle(pool, playerId, false);
  const state = await readState(pool, castle.id);
  const settled = settleConstruction(state.levels, state.rows.map(toConstruction), now);
  const { buildings } = loadContent();
  return {
    now: new Date(now).toISOString(),
    levels: settled.levels,
    buildings: buildingStatuses(
      castle.faction,
      buildings,
      settled.levels,
      settled.running,
      loadCastleRules().construction,
    ),
  };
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
    public readonly code: keyof typeof problemMessages | "insufficient_resources" | "not_building",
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
    const state = await settle(client, castle.id, now);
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
    if (plan.minutes === 0) await settle(client, castle.id, now);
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
    const state = await settle(client, castle.id, now);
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
