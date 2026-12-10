import { randomUUID } from "node:crypto";
import {
  type Balances,
  emptyBalances,
  type LedgerEntry,
  type ResourceId,
  resourceIds,
  type WalletChanges,
  type WalletReason,
} from "@atlas/shared";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";

/** A change would take a balance below zero. Nothing was applied. */
export class InsufficientResourcesError extends Error {
  constructor(public readonly missing: WalletChanges) {
    super(
      `Not enough resources: ${Object.entries(missing)
        .map(([resource, amount]) => `${resource} ${amount}`)
        .join(", ")}`,
    );
  }
}

export interface ChangeOptions {
  reason: WalletReason;
  ref?: string;
  /** Same key for the same player → the operation runs once; later calls return the first result. */
  idempotencyKey?: string;
}

export interface ChangeResult {
  operationId: string;
  /** False when an earlier operation with the same idempotency key already did this. */
  applied: boolean;
  balances: Balances;
}

export async function getBalances(db: Pool | PoolClient, playerId: string): Promise<Balances> {
  const { rows } = await db.query<{ resource: ResourceId; amount: string }>(
    "SELECT resource, amount FROM wallets WHERE player_id = $1",
    [playerId],
  );
  const balances = emptyBalances();
  for (const row of rows) if (row.resource in balances) balances[row.resource] = Number(row.amount);
  return balances;
}

/**
 * Applies a change inside the caller's transaction: all resources or none.
 * Rows are locked in a fixed order (resource id), so two operations on the same wallets
 * (a trade between two players, say) cannot deadlock. Throws InsufficientResourcesError
 * when any balance would go below zero; the caller's transaction should then roll back.
 */
export async function changeWalletInTransaction(
  client: PoolClient,
  playerId: string,
  changes: WalletChanges,
  options: ChangeOptions,
): Promise<ChangeResult> {
  const entries = Object.entries(changes)
    .filter((entry): entry is [ResourceId, number] => typeof entry[1] === "number" && entry[1] !== 0)
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [resource, delta] of entries) {
    if (!resourceIds.includes(resource)) throw new Error(`unknown resource "${resource}"`);
    if (!Number.isSafeInteger(delta)) throw new Error(`delta for ${resource} must be an integer`);
  }
  if (entries.length === 0) throw new Error("empty wallet change");

  if (options.idempotencyKey) {
    const existing = await client.query<{ id: string }>(
      "SELECT id FROM wallet_operations WHERE player_id = $1 AND idempotency_key = $2",
      [playerId, options.idempotencyKey],
    );
    const found = existing.rows[0];
    if (found) return { operationId: found.id, applied: false, balances: await getBalances(client, playerId) };
  }

  const operationId = randomUUID();
  await client.query("INSERT INTO wallet_operations (id, player_id, idempotency_key, reason) VALUES ($1, $2, $3, $4)", [
    operationId,
    playerId,
    options.idempotencyKey ?? null,
    options.reason,
  ]);

  // Make sure every touched row exists, then lock them in order.
  await client.query(
    `INSERT INTO wallets (player_id, resource, amount)
     SELECT $1, r, 0 FROM unnest($2::text[]) AS r ON CONFLICT DO NOTHING`,
    [playerId, entries.map(([resource]) => resource)],
  );
  const locked = await client.query<{ resource: ResourceId; amount: string }>(
    `SELECT resource, amount FROM wallets WHERE player_id = $1 AND resource = ANY($2::text[])
     ORDER BY resource FOR UPDATE`,
    [playerId, entries.map(([resource]) => resource)],
  );
  const current = new Map(locked.rows.map((row) => [row.resource, Number(row.amount)]));

  const missing: WalletChanges = {};
  for (const [resource, delta] of entries) {
    const after = (current.get(resource) ?? 0) + delta;
    if (after < 0) missing[resource] = -after;
  }
  if (Object.keys(missing).length > 0) throw new InsufficientResourcesError(missing);

  for (const [resource, delta] of entries) {
    const after = (current.get(resource) ?? 0) + delta;
    await client.query("UPDATE wallets SET amount = $3 WHERE player_id = $1 AND resource = $2", [
      playerId,
      resource,
      after,
    ]);
    await client.query(
      `INSERT INTO wallet_ledger (player_id, operation_id, resource, delta, balance_after, reason, ref)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [playerId, operationId, resource, delta, after, options.reason, options.ref ?? null],
    );
  }
  return { operationId, applied: true, balances: await getBalances(client, playerId) };
}

/** Applies a change in its own transaction. See changeWalletInTransaction. */
export async function changeWallet(
  pool: Pool,
  playerId: string,
  changes: WalletChanges,
  options: ChangeOptions,
): Promise<ChangeResult> {
  try {
    return await withTransaction(pool, (client) => changeWalletInTransaction(client, playerId, changes, options));
  } catch (error) {
    // Two concurrent calls with the same idempotency key: the loser hits the unique index. Return the winner.
    if ((error as { code?: string }).code === "23505" && options.idempotencyKey) {
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM wallet_operations WHERE player_id = $1 AND idempotency_key = $2",
        [playerId, options.idempotencyKey],
      );
      if (rows[0]) return { operationId: rows[0].id, applied: false, balances: await getBalances(pool, playerId) };
    }
    throw error;
  }
}

export async function getLedger(pool: Pool, playerId: string, limit = 50): Promise<LedgerEntry[]> {
  const { rows } = await pool.query<{
    id: string;
    operation_id: string;
    resource: ResourceId;
    delta: string;
    balance_after: string;
    reason: WalletReason;
    ref: string | null;
    created_at: Date;
  }>(
    `SELECT id, operation_id, resource, delta, balance_after, reason, ref, created_at
     FROM wallet_ledger WHERE player_id = $1 ORDER BY id DESC LIMIT $2`,
    [playerId, Math.min(Math.max(1, limit), 500)],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    operationId: row.operation_id,
    resource: row.resource,
    delta: Number(row.delta),
    balanceAfter: Number(row.balance_after),
    reason: row.reason,
    ref: row.ref,
    createdAt: row.created_at.toISOString(),
  }));
}

/** Resources whose balance differs from the sum of their ledger deltas. Empty means the books balance. */
export async function auditWallet(db: Pool | PoolClient, playerId: string): Promise<string[]> {
  const { rows } = await db.query<{ resource: string }>(
    `SELECT coalesce(w.resource, l.resource) AS resource
     FROM (SELECT resource, amount FROM wallets WHERE player_id = $1) w
     FULL JOIN (SELECT resource, sum(delta) AS total FROM wallet_ledger WHERE player_id = $1 GROUP BY resource) l
       ON l.resource = w.resource
     WHERE coalesce(w.amount, 0) <> coalesce(l.total, 0)`,
    [playerId],
  );
  return rows.map((row) => row.resource);
}
