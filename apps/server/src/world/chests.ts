import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type ChestRules,
  chestLevel,
  chestLoot,
  chestRulesSchema,
  type FindResult,
  type WalletChanges,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { type Pool, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { loadReach } from "../location/reach";
import { addPlayerXp } from "../player/levels";
import { takeFind } from "./finds";
import { currentPeriod } from "./generation";
import { clearObject } from "./lairs";

const file = fileURLToPath(new URL("../../../../content/world/chests.json", import.meta.url));
let cached: ChestRules | undefined;
export function loadChestRules(): ChestRules {
  cached ??= chestRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

export class ChestError extends Error {
  constructor(
    public readonly code: "not_found" | "already_open" | "location_required" | "too_far",
    message: string,
  ) {
    super(message);
  }
}
const statusOf: Record<ChestError["code"], number> = {
  not_found: 404,
  already_open: 409,
  location_required: 409,
  too_far: 403,
};

/** Opens a chest the player stands at. It goes to the first who comes. */
export async function openChest(
  pool: Pool,
  playerId: string,
  id: string,
  now = Date.now(),
): Promise<{ loot: WalletChanges; find: FindResult | null }> {
  const rules = loadChestRules();
  const { rows } = await pool.query<{ kind: string; level: number; cell: string; period: number }>(
    "SELECT kind, level, cell, period FROM world_objects WHERE id = $1",
    [id],
  );
  const chest = rows[0];
  if (chest?.kind !== "chest" || chest.period !== currentPeriod(now)) {
    throw new ChestError("not_found", "Цієї скрині вже немає.");
  }
  const problem = await presenceProblem(pool, playerId, chest.cell, {
    maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
    maxSteps: loadReach().cellSteps,
  });
  if (problem === "location_required")
    throw new ChestError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  if (problem) throw new ChestError(problem, "Підійди ближче до скрині.");
  const loot = chestLoot(id, chest.level, rules);
  const find = await withTransaction(pool, async (client) => {
    if (!(await clearObject(client, id))) throw new ChestError("already_open", "Хтось відкрив її раніше.");
    // No word in the journal about where: it would become a map of somebody's walks.
    await changeWalletInTransaction(client, playerId, loot, { reason: "chest" });
    await addPlayerXp(client, playerId, chestLevel(chest.level, rules).xp);
    return takeFind(client, playerId, { id, level: chest.level });
  });
  return { loot, find };
}

/** POST /world/chests/:id/open — take what lies in a chest, standing near it. */
export function registerChestRoutes(app: FastifyInstance, pool: Pool): void {
  app.post<{ Params: { id: string } }>("/world/chests/:id/open", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await openChest(pool, request.player.id, request.params.id);
    } catch (error) {
      if (!(error instanceof ChestError)) throw error;
      return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message });
    }
  });
}
