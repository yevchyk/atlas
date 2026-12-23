import {
  type Amounts,
  accrue,
  type CellId,
  cellOf,
  type LatLng,
  type OutpostView,
  periodBounds,
  periodOf,
  productionRates,
  type ResourceId,
  seedFromString,
  splitWhole,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { placeInCell } from "../world/forbidden";
import { objectsWithin } from "../world/generation";
import { loadObjectsConfig } from "../world/objects-config";
import { loadOutpostConfig } from "./config";

/** A rule of the game said no. `code` goes to the API as the error code. */
export class OutpostError extends Error {
  constructor(
    public readonly code:
      | "location_required"
      | "too_far"
      | "limit_reached"
      | "cell_taken"
      | "forbidden_zone"
      | "not_found"
      | "insufficient_resources",
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

interface OutpostRow {
  id: string;
  owner_id: string;
  cell: string;
  lat: number;
  lng: number;
  stored: Amounts;
  accrued_at: Date;
  created_at: Date;
}

const selectOutpost = `SELECT id, owner_id, cell, ST_Y(location) AS lat, ST_X(location) AS lng, stored, accrued_at, created_at
  FROM outposts`;

/** The player must have reported a fresh position close enough to `cell`. Uses real time, not game time. */
async function requirePresence(pool: Pool, playerId: string, cell: CellId, maxSteps: number): Promise<void> {
  const { presence } = loadOutpostConfig();
  const problem = await presenceProblem(pool, playerId, cell, {
    maxAgeMinutes: presence.maxLocationAgeMinutes,
    maxSteps,
  });
  if (problem === "location_required") throw new OutpostError(problem, "Спершу надішли своє місцезнаходження.");
  if (problem === "too_far") throw new OutpostError(problem, "Ти задалеко від цього місця.");
}

/**
 * Replays production from `accrued_at` to `now`, period by period (objects change every period),
 * capped by storage. Lazy: nothing ran while nobody looked.
 */
async function computeState(pool: Pool, row: OutpostRow, now: number) {
  const config = loadOutpostConfig();
  const { config: catalogue } = loadObjectsConfig();
  const periodMs = catalogue.periodHours * 3_600_000;
  const location = { lat: row.lat, lng: row.lng };
  let from = Math.max(row.accrued_at.getTime(), now - config.maxCatchUpPeriods * periodMs);
  let stored: Amounts = { ...row.stored };

  while (from < now) {
    const period = periodOf(from, catalogue.periodHours);
    const sliceEnd = Math.min(now, periodBounds(period, catalogue.periodHours).end);
    const objects = await objectsWithin(pool, location, config.collectRadiusMeters, period, now);
    stored = accrue(stored, productionRates(objects, catalogue), (sliceEnd - from) / 3_600_000, config.storageCap);
    from = sliceEnd;
  }

  const currentObjects = await objectsWithin(
    pool,
    location,
    config.collectRadiusMeters,
    periodOf(now, catalogue.periodHours),
    now,
  );
  const rates = productionRates(currentObjects, catalogue);
  return { stored, rates, objects: currentObjects };
}

function fullAt(stored: Amounts, rates: Amounts, caps: Amounts, now: number): string | null {
  let latest = -1;
  for (const [resource, rate] of Object.entries(rates) as Array<[ResourceId, number]>) {
    if (rate <= 0) continue;
    const missing = (caps[resource] ?? 0) - (stored[resource] ?? 0);
    latest = Math.max(latest, Math.max(0, missing) / rate);
  }
  return latest < 0 ? null : new Date(now + latest * 3_600_000).toISOString();
}

async function toView(pool: Pool, row: OutpostRow, now: number): Promise<OutpostView> {
  const config = loadOutpostConfig();
  const state = await computeState(pool, row, now);
  return {
    id: row.id,
    cell: row.cell,
    lat: row.lat,
    lng: row.lng,
    createdAt: row.created_at.toISOString(),
    ready: splitWhole(state.stored).whole,
    stored: state.stored,
    rates: state.rates,
    caps: config.storageCap,
    fullAt: fullAt(state.stored, state.rates, config.storageCap, now),
    objects: state.objects.map((o) => ({
      id: o.id,
      kind: o.kind,
      level: o.level,
      lat: o.lat,
      lng: o.lng,
      distance: o.distance,
    })),
  };
}

export async function listOutposts(pool: Pool, playerId: string, now = gameNow()): Promise<OutpostView[]> {
  const { rows } = await pool.query<OutpostRow>(`${selectOutpost} WHERE owner_id = $1 ORDER BY created_at`, [playerId]);
  return Promise.all(rows.map((row) => toView(pool, row, now)));
}

/**
 * Places an outpost in the cell where the player stands (the server checks), in an allowed spot
 * of that cell, paying the cost unless it is the player's first outpost.
 */
export async function placeOutpost(pool: Pool, playerId: string, point: LatLng, now = gameNow()): Promise<OutpostView> {
  const config = loadOutpostConfig();
  const cell = cellOf(point);
  await requirePresence(pool, playerId, cell, config.presence.placeMaxCellSteps);

  const spot = await placeInCell(pool, cell, { count: 1, seed: seedFromString(`outpost:${cell}`) });
  const location = spot.points[0];
  if (!location) throw new OutpostError("forbidden_zone", "Тут не можна ставити аванпост.");

  const id = await withTransaction(pool, async (client: PoolClient) => {
    // Serialise this player's placements so two requests cannot both squeeze under the limit.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`outposts:${playerId}`]);
    const { rows } = await client.query<{ count: number; placed: number }>(
      `SELECT (SELECT count(*)::int FROM outposts WHERE owner_id = $1) AS count,
              (SELECT outposts_placed FROM players WHERE id = $1) AS placed`,
      [playerId],
    );
    const count = rows[0]?.count ?? 0;
    if (count >= config.maxPerPlayer) {
      throw new OutpostError("limit_reached", `Можна мати не більше ${config.maxPerPlayer} аванпостів.`);
    }
    const free = config.firstOutpostFree && (rows[0]?.placed ?? 0) === 0;

    let inserted: { id: string } | undefined;
    try {
      const result = await client.query<{ id: string }>(
        `INSERT INTO outposts (owner_id, cell, location, stored, accrued_at)
         VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326), '{}', $5) RETURNING id`,
        [playerId, cell, location.lng, location.lat, new Date(now)],
      );
      inserted = result.rows[0];
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new OutpostError("cell_taken", "У цій комірці вже є аванпост.");
      }
      throw error;
    }
    if (!inserted) throw new Error("outpost insert returned nothing");

    if (!free) {
      const cost = Object.fromEntries(Object.entries(config.cost).map(([r, v]) => [r, -v]));
      try {
        await changeWalletInTransaction(client, playerId, cost, { reason: "building", ref: `outpost:${inserted.id}` });
      } catch (error) {
        if ((error as { missing?: unknown }).missing) {
          throw new OutpostError("insufficient_resources", "Не вистачає ресурсів на аванпост.", {
            missing: (error as { missing: unknown }).missing,
          });
        }
        throw error;
      }
    }
    await client.query("UPDATE players SET outposts_placed = outposts_placed + 1 WHERE id = $1", [playerId]);
    return inserted.id;
  });

  const { rows } = await pool.query<OutpostRow>(`${selectOutpost} WHERE id = $1`, [id]);
  return toView(pool, rows[0] as OutpostRow, now);
}

/** Empties an outpost's whole units into the owner's wallet. Fractions stay and keep growing. */
export async function collectOutpost(
  pool: Pool,
  playerId: string,
  outpostId: string,
  now = gameNow(),
): Promise<{ collected: Amounts; outpost: OutpostView }> {
  const config = loadOutpostConfig();
  const found = await pool.query<OutpostRow>(`${selectOutpost} WHERE id = $1 AND owner_id = $2`, [outpostId, playerId]);
  const row = found.rows[0];
  if (!row) throw new OutpostError("not_found", "Такого аванпоста немає.");
  if (config.presence.collectRequiresPresence) {
    await requirePresence(pool, playerId, row.cell, config.presence.collectMaxCellSteps);
  }

  let latest: OutpostRow = row;
  let collected: Amounts | null = null;
  // Each repeat means another collect finished in between, so this ends.
  while (collected === null) {
    const read = latest;
    // Production reads the world through the pool, so it runs before the transaction takes a connection:
    // a request that held one connection while waiting for another could use up the pool.
    const state = await computeState(pool, read, now);
    const outcome = await withTransaction<{ collected: Amounts } | { changed: OutpostRow }>(pool, async (client) => {
      const locked = await client.query<OutpostRow>(`${selectOutpost} WHERE id = $1 FOR UPDATE`, [outpostId]);
      const current = locked.rows[0];
      if (!current) throw new OutpostError("not_found", "Такого аванпоста немає.");
      // Changed since it was read: compute again from what the other collect left.
      if (
        current.accrued_at.getTime() !== read.accrued_at.getTime() ||
        JSON.stringify(current.stored) !== JSON.stringify(read.stored)
      ) {
        return { changed: current };
      }
      const { whole, remainder } = splitWhole(state.stored);
      if (Object.keys(whole).length > 0) {
        await changeWalletInTransaction(client, playerId, whole, {
          reason: "outpost_collect",
          ref: `outpost:${outpostId}`,
          idempotencyKey: `outpost:${outpostId}:${current.accrued_at.toISOString()}`,
        });
      }
      await client.query("UPDATE outposts SET stored = $2, accrued_at = $3 WHERE id = $1", [
        outpostId,
        JSON.stringify(remainder),
        new Date(now),
      ]);
      return { collected: whole };
    });
    if ("changed" in outcome) latest = outcome.changed;
    else collected = outcome.collected;
  }

  const { rows } = await pool.query<OutpostRow>(`${selectOutpost} WHERE id = $1`, [outpostId]);
  return { collected, outpost: await toView(pool, rows[0] as OutpostRow, now) };
}
