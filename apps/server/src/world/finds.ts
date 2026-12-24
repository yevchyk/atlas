import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type FindResult,
  type FindRules,
  type FoundCounts,
  findIn,
  findRulesSchema,
  onShelf,
  shelfOf,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";

const file = fileURLToPath(new URL("../../../../content/world/finds.json", import.meta.url));
let cached: FindRules | undefined;
export function loadFindRules(): FindRules {
  cached ??= findRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

export async function getFinds(db: Pool | PoolClient, playerId: string): Promise<FoundCounts> {
  const { rows } = await db.query<{ find: string; count: number }>(
    "SELECT find, count FROM player_finds WHERE player_id = $1",
    [playerId],
  );
  return Object.fromEntries(rows.map((r) => [r.find, r.count]));
}

/**
 * The thing that lay in a chest goes to the player, inside the transaction that opens it: a new one to its shelf,
 * a known one turns into money, the last one of a shelf brings the prize of the shelf.
 */
export async function takeFind(
  client: PoolClient,
  playerId: string,
  chest: { id: string; level: number },
): Promise<FindResult | null> {
  const rules = loadFindRules();
  // Nobody starts a collection with an empty chest: the first one always has a thing in it.
  const beginner = Object.keys(await getFinds(client, playerId)).length === 0;
  const find = findIn(chest.id, chest.level, beginner ? { ...rules, chance: rules.chance.map(() => 100) } : rules);
  if (!find) return null;
  const { rows } = await client.query<{ count: number }>(
    `INSERT INTO player_finds (player_id, find) VALUES ($1, $2)
     ON CONFLICT (player_id, find) DO UPDATE SET count = player_finds.count + 1 RETURNING count`,
    [playerId, find.id],
  );
  const first = rows[0]?.count === 1;
  if (!first) {
    await changeWalletInTransaction(client, playerId, rules.again, {
      reason: "find",
      ref: `chest:${chest.id}`,
      idempotencyKey: `find:${chest.id}`,
    });
    return { id: find.id, first, prize: null };
  }
  const shelf = shelfOf(find.id, rules);
  if (!shelf || onShelf(shelf, await getFinds(client, playerId)) < shelf.finds.length) {
    return { id: find.id, first, prize: null };
  }
  await changeWalletInTransaction(client, playerId, shelf.prize, {
    reason: "find",
    ref: `shelf:${shelf.id}`,
    idempotencyKey: `shelf:${playerId}:${shelf.id}`,
  });
  return { id: find.id, first, prize: shelf.prize };
}

/** GET /finds — what the player has found in chests, for the walker's diary. */
export function registerFindRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/finds", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { found: await getFinds(pool, request.player.id) };
  });
}
