import { type BattleAction, strategyIds, toRecord } from "@atlas/battle";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { CardError } from "../cards/service";
import type { Pool } from "../db/pool";
import { getBattleReward, registerBattleRewards } from "./rewards";
import {
  BattleError,
  type BattleRow,
  getBattle,
  listBattles,
  previewSiege,
  startLairBattle,
  startSiege,
  submitMove,
} from "./service";

const startSchema = z.object({
  lairId: z.string().min(1),
  strategy: z.enum(strategyIds).optional(),
  quick: z.boolean().optional(),
});

const siegeSchema = z.object({
  strategy: z.enum(strategyIds).optional(),
  quick: z.boolean().optional(),
});

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("skip"), unit: z.string() }),
  z.object({ type: z.literal("attack"), unit: z.string(), target: z.string() }),
  z.object({ type: z.literal("ability"), unit: z.string(), ability: z.string() }),
  z.object({ type: z.literal("hero"), unit: z.string() }),
]);

const statusOf: Record<BattleError["code"], number> = {
  location_required: 409,
  too_far: 403,
  not_found: 404,
  already_cleared: 409,
  too_many_battles: 409,
  no_free_hero: 409,
  own_castle: 409,
  level_too_low: 403,
  under_siege: 409,
  shielded: 409,
  insufficient_resources: 409,
  not_yours: 403,
  finished: 409,
  not_your_turn: 409,
  invalid_move: 400,
};

function view(row: BattleRow) {
  return {
    id: row.id,
    kind: row.kind,
    targetId: row.target_id,
    status: row.status,
    strategy: row.strategy,
    deadline: row.turn_deadline?.toISOString() ?? null,
    winner: row.winner,
    state: row.state,
  };
}

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof BattleError)
    return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message });
  if (error instanceof CardError) return reply.code(409).send({ error: error.code, message: error.message });
  throw error;
}

/**
 * POST /battles {lairId, strategy?, quick?} — start (only near the lair).
 * GET /battles, GET /battles/:id — my battles (missed deadlines are applied on read).
 * POST /battles/:id/moves {action} — my move.
 * GET /battles/:id/record — the record to replay the battle on the client.
 * GET /castles/:id/siege — what besieging that castle would cost and what stands in the way.
 * POST /castles/:id/siege {strategy?, quick?} — besiege it (within 1 km of its public point).
 */
export function registerBattleRoutes(app: FastifyInstance, pool: Pool): void {
  registerBattleRewards();

  app.post("/battles", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = startSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібен lairId." });
    try {
      const row = await startLairBattle(pool, request.player.id, parsed.data.lairId, parsed.data);
      return reply.code(201).send({ battle: view(row), reward: await getBattleReward(pool, row.id) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>("/castles/:id/siege", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(404).send({ error: "not_found" });
    return { siege: await previewSiege(pool, request.player.id, request.params.id) };
  });

  app.post<{ Params: { id: string } }>("/castles/:id/siege", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(404).send({ error: "not_found" });
    const parsed = siegeSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Погані параметри облоги." });
    try {
      const row = await startSiege(pool, request.player.id, request.params.id, parsed.data);
      return reply.code(201).send({ battle: view(row), reward: null });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/battles", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return {
      battles: (await listBattles(pool, request.player.id)).map((row) => ({ ...view(row), state: undefined })),
    };
  });

  app.get<{ Params: { id: string } }>("/battles/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(404).send({ error: "not_found" });
    try {
      const row = await getBattle(pool, request.player.id, request.params.id);
      return { battle: view(row), reward: await getBattleReward(pool, row.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get<{ Params: { id: string } }>("/battles/:id/record", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(404).send({ error: "not_found" });
    try {
      return { record: toRecord((await getBattle(pool, request.player.id, request.params.id)).state) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>("/battles/:id/moves", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(404).send({ error: "not_found" });
    const parsed = z.object({ action: actionSchema }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Неправильний хід." });
    try {
      const row = await submitMove(pool, request.player.id, request.params.id, parsed.data.action as BattleAction);
      return { battle: view(row), reward: await getBattleReward(pool, row.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
