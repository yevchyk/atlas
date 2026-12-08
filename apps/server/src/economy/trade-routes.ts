import { tradeOfferSchema } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { seedIds } from "../seeds/types";
import { acceptTrade, closeTrade, listTrades, offerTrade, TradeError } from "./trades";
import { changeWallet, getBalances } from "./wallet";

const statusOf: Record<TradeError["code"], number> = {
  not_found: 404,
  not_yours: 403,
  not_pending: 409,
  expired: 409,
  unknown_player: 404,
  too_many_offers: 429,
  insufficient_resources: 409,
};

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof TradeError) {
    return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message, ...error.details });
  }
  throw error;
}

const idSchema = z.string().uuid();

/**
 * POST /trades {to, give, want} — offer a trade to another player.
 * GET /trades — my incoming and outgoing trades.
 * POST /trades/:id/accept | decline | cancel.
 * Dev only: POST /dev/trader — a second player to trade with in the Lab; POST /dev/trades/:id/accept-as-trader.
 */
export function registerTradeRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.post("/trades", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = tradeOfferSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "" });
    }
    try {
      return reply.code(201).send({ trade: await offerTrade(pool, request.player.id, parsed.data) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/trades", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { trades: await listTrades(pool, request.player.id) };
  });

  for (const action of ["accept", "decline", "cancel"] as const) {
    app.post<{ Params: { id: string } }>(`/trades/:id/${action}`, async (request, reply) => {
      if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
      if (!idSchema.safeParse(request.params.id).success) {
        return reply.code(404).send({ error: "not_found", message: "Такої угоди немає." });
      }
      try {
        const trade =
          action === "accept"
            ? await acceptTrade(pool, request.player.id, request.params.id)
            : await closeTrade(pool, request.player.id, request.params.id, action);
        return { trade, balances: await getBalances(pool, request.player.id) };
      } catch (error) {
        return sendError(reply, error);
      }
    });
  }

  app.post("/dev/trader", async (_request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    const inserted = await pool.query(
      "INSERT INTO players (id, name) VALUES ($1, 'Мандрівний торговець') ON CONFLICT (id) DO NOTHING RETURNING id",
      [seedIds.trader],
    );
    if (inserted.rowCount) {
      await changeWallet(
        pool,
        seedIds.trader,
        { gold: 5000, wood: 100, ore: 100, gems: 20, crystal: 20 },
        {
          reason: "dev_grant",
          ref: "lab:trader",
        },
      );
    }
    return {
      trader: { id: seedIds.trader, name: "Мандрівний торговець" },
      balances: await getBalances(pool, seedIds.trader),
    };
  });

  app.post<{ Params: { id: string } }>("/dev/trades/:id/accept-as-trader", async (request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    if (!idSchema.safeParse(request.params.id).success) {
      return reply.code(404).send({ error: "not_found", message: "Такої угоди немає." });
    }
    try {
      return { trade: await acceptTrade(pool, seedIds.trader, request.params.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
