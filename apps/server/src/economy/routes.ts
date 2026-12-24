import { type InsufficientResources, walletChangesSchema } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { numeric } from "../util/numeric";
import { changeWallet, getBalances, getLedger, InsufficientResourcesError } from "./wallet";

const ledgerQuery = z.object({ limit: numeric(z.number().int().min(1).max(500).default(50)) });
const grantSchema = z.object({ changes: walletChangesSchema, idempotencyKey: z.string().min(1).max(100).optional() });

/**
 * GET /wallet — the player's balances (every resource, zeros included).
 * GET /wallet/ledger?limit — the latest journal entries, newest first.
 * POST /dev/wallet/grant — dev only: add or take resources, for the Lab and manual testing.
 */
export function registerWalletRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.get("/wallet", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { balances: await getBalances(pool, request.player.id) };
  });

  app.get("/wallet/ledger", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = ledgerQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "limit: від 1 до 500." });
    return { entries: await getLedger(pool, request.player.id, parsed.data.limit) };
  });

  app.post("/dev/wallet/grant", async (request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = grantSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "" });
    }
    try {
      return await changeWallet(pool, request.player.id, parsed.data.changes, {
        reason: "dev_grant",
        ref: "lab",
        idempotencyKey: parsed.data.idempotencyKey,
      });
    } catch (error) {
      if (error instanceof InsufficientResourcesError) {
        const body: InsufficientResources = {
          error: "insufficient_resources",
          message: "Не вистачає ресурсів.",
          missing: error.missing,
        };
        return reply.code(409).send(body);
      }
      throw error;
    }
  });
}
