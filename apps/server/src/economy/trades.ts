import { type TradeOffer, type TradeStatus, type TradeView, tradeLegs, type WalletChanges } from "@atlas/shared";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "./wallet";

export const TRADE_TTL_HOURS = 24;
export const MAX_PENDING_OFFERS = 10;

export class TradeError extends Error {
  constructor(
    public readonly code:
      | "not_found"
      | "not_yours"
      | "not_pending"
      | "expired"
      | "unknown_player"
      | "too_many_offers"
      | "insufficient_resources",
    message: string,
    public readonly details?: { player: "offerer" | "accepter"; missing: WalletChanges },
  ) {
    super(message);
  }
}

interface TradeRow {
  id: string;
  from_player: string;
  from_name: string;
  to_player: string;
  to_name: string;
  give: WalletChanges;
  want: WalletChanges;
  status: TradeStatus;
  created_at: Date;
  expires_at: Date;
  resolved_at: Date | null;
}

const selectTrade = `SELECT t.id, t.from_player, f.name AS from_name, t.to_player, p.name AS to_name, t.give, t.want,
    t.status, t.created_at, t.expires_at, t.resolved_at
  FROM trades t JOIN players f ON f.id = t.from_player JOIN players p ON p.id = t.to_player`;

function toView(row: TradeRow, now: number): TradeView {
  const expired = row.status === "pending" && row.expires_at.getTime() <= now;
  return {
    id: row.id,
    from: { id: row.from_player, name: row.from_name },
    to: { id: row.to_player, name: row.to_name },
    give: row.give,
    want: row.want,
    status: expired ? "expired" : row.status,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    resolvedAt: row.resolved_at?.toISOString() ?? null,
  };
}

/** Offers a trade. Moves nothing: resources are checked and moved only when the other player accepts. */
export async function offerTrade(
  pool: Pool,
  fromPlayer: string,
  offer: TradeOffer,
  now = Date.now(),
): Promise<TradeView> {
  if (offer.to === fromPlayer) throw new TradeError("unknown_player", "Не можна торгувати з собою.");
  const target = await pool.query("SELECT 1 FROM players WHERE id = $1", [offer.to]);
  if (target.rowCount === 0) throw new TradeError("unknown_player", "Такого гравця немає.");
  const id = await withTransaction(pool, async (client) => {
    // One player's offers go one after another, or several sent together would all see a free place.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`trades:${fromPlayer}`]);
    const pending = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM trades WHERE from_player = $1 AND status = 'pending' AND expires_at > $2",
      [fromPlayer, new Date(now)],
    );
    if ((pending.rows[0]?.n ?? 0) >= MAX_PENDING_OFFERS) {
      throw new TradeError("too_many_offers", `Не більше ${MAX_PENDING_OFFERS} відкритих пропозицій.`);
    }
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO trades (from_player, to_player, give, want, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        fromPlayer,
        offer.to,
        JSON.stringify(offer.give),
        JSON.stringify(offer.want),
        new Date(now),
        new Date(now + TRADE_TTL_HOURS * 3_600_000),
      ],
    );
    return rows[0]?.id ?? "";
  });
  return getTrade(pool, id, now);
}

export async function getTrade(pool: Pool | PoolClient, id: string, now = Date.now()): Promise<TradeView> {
  const { rows } = await pool.query<TradeRow>(`${selectTrade} WHERE t.id = $1`, [id]);
  const row = rows[0];
  if (!row) throw new TradeError("not_found", "Такої угоди немає.");
  return toView(row, now);
}

export async function listTrades(pool: Pool, playerId: string, now = Date.now()): Promise<TradeView[]> {
  const { rows } = await pool.query<TradeRow>(
    `${selectTrade} WHERE t.from_player = $1 OR t.to_player = $1 ORDER BY t.created_at DESC LIMIT 50`,
    [playerId],
  );
  return rows.map((row) => toView(row, now));
}

/** Test hooks: run between the two legs of an accepted trade, to prove an interruption loses nothing. */
export interface AcceptHooks {
  afterFirstLeg?: (client: PoolClient) => Promise<void>;
}

/**
 * Accepts a trade: both wallets change in one transaction, or neither does.
 * The trade row is locked first, so a double accept applies once; wallets are changed in a fixed
 * order (by player id), so two trades between the same players in opposite directions cannot deadlock.
 */
export async function acceptTrade(
  pool: Pool,
  playerId: string,
  tradeId: string,
  now = Date.now(),
  hooks: AcceptHooks = {},
): Promise<TradeView> {
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<TradeRow>(`${selectTrade} WHERE t.id = $1 FOR UPDATE OF t`, [tradeId]);
    const trade = rows[0];
    if (!trade) throw new TradeError("not_found", "Такої угоди немає.");
    if (trade.to_player !== playerId) throw new TradeError("not_yours", "Цю угоду пропонували не тобі.");
    if (trade.status !== "pending") throw new TradeError("not_pending", "Угода вже закрита.");
    if (trade.expires_at.getTime() <= now) throw new TradeError("expired", "Угода прострочена.");

    const legs = tradeLegs(trade.give, trade.want);
    const steps = [
      { player: trade.from_player, changes: legs.offerer, role: "offerer" as const },
      { player: trade.to_player, changes: legs.accepter, role: "accepter" as const },
    ].sort((a, b) => a.player.localeCompare(b.player));

    for (const [index, step] of steps.entries()) {
      if (Object.keys(step.changes).length === 0) continue;
      try {
        await changeWalletInTransaction(client, step.player, step.changes, {
          reason: "trade",
          ref: `trade:${trade.id}`,
          idempotencyKey: `trade:${trade.id}`,
        });
      } catch (error) {
        if (error instanceof InsufficientResourcesError) {
          const who = step.role === "offerer" ? "У того, хто пропонує," : "У тебе";
          throw new TradeError("insufficient_resources", `${who} не вистачає ресурсів.`, {
            player: step.role,
            missing: error.missing,
          });
        }
        throw error;
      }
      if (index === 0) await hooks.afterFirstLeg?.(client);
    }

    await client.query("UPDATE trades SET status = 'accepted', resolved_at = $2 WHERE id = $1", [
      trade.id,
      new Date(now),
    ]);
  });
  return getTrade(pool, tradeId, now);
}

/** Declines (the other player) or cancels (the one who offered) a pending trade. */
export async function closeTrade(
  pool: Pool,
  playerId: string,
  tradeId: string,
  action: "decline" | "cancel",
  now = Date.now(),
): Promise<TradeView> {
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<TradeRow>(`${selectTrade} WHERE t.id = $1 FOR UPDATE OF t`, [tradeId]);
    const trade = rows[0];
    if (!trade) throw new TradeError("not_found", "Такої угоди немає.");
    const allowed = action === "decline" ? trade.to_player === playerId : trade.from_player === playerId;
    if (!allowed) throw new TradeError("not_yours", "Це не твоя угода.");
    if (trade.status !== "pending") throw new TradeError("not_pending", "Угода вже закрита.");
    await client.query("UPDATE trades SET status = $2, resolved_at = $3 WHERE id = $1", [
      trade.id,
      action === "decline" ? "declined" : "cancelled",
      new Date(now),
    ]);
  });
  return getTrade(pool, tradeId, now);
}
