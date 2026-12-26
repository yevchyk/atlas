import { type FieldBegin, type FieldOrder, type FieldStart, type FortPlan, strategyIds } from "@atlas/battle/field";
import { battleFormatIds, castleSides, fortPieceSchema, idSchema, spellIds } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Pool } from "../db/pool";
import { pointFields } from "../util/numeric";
import { previewDuel, startDuel } from "./duel";
import { FieldError, fieldStatusOf } from "./errors";
import { getFort, repairFort, saveFort, yardOnMap } from "./fort";
import { homeField } from "./home";
import { giveLesson } from "./lesson";
import { claimNight, getNight, planNight, replayNight } from "./night";
import { listNotes, readNotes } from "./notes";
import {
  beginFieldBattle,
  hurryFieldBattle,
  leaveFieldBattle,
  listFieldBattles,
  lookAtFieldBattle,
  orderFieldBattle,
  pauseFieldBattle,
  replyOf,
  setFieldAuto,
  settleSieges,
  stageReply,
  summaryOf,
} from "./service";
import { siteGround } from "./site";
import { attackLair, besiegeCastle, firstField, previewCastle, previewLair, startFieldBattle } from "./start";
import type { TileSource } from "./tiles";

const whole = z.number().int().min(-1_000_000).max(1_000_000);
const point = z.object({ x: whole, y: whole }).strict();

const ownSquads = z.array(z.object({ troop: idSchema, count: z.number().int().min(1).max(1000) }).strict()).max(12);
const sentSquads = z
  .array(
    z
      .object({ troop: idSchema, count: z.number().int().min(1).max(1000), band: z.string().uuid().optional() })
      .strict(),
  )
  .max(12);
const leader = z.string().min(1).max(40).optional();

const startSchema = z
  .object({
    scenario: idSchema,
    army: z.enum(["own", "scenario"]),
    format: z.enum(battleFormatIds).optional(),
    squads: sentSquads.default([]),
    leader,
    stake: idSchema.optional(),
  })
  .strict();
export const attackSchema = z.object({ squads: sentSquads, leader }).strict();
const siegeSchema = attackSchema.extend({ side: z.enum(castleSides).optional() }).strict();

/** `broken` is the server's to say. */
const fortSchema = z
  .object({
    pieces: z.array(fortPieceSchema.omit({ broken: true })).max(200),
    garrison: ownSquads,
    doctrine: z.enum(strategyIds),
  })
  .strict();

const beginSchema = z
  .object({
    doctrine: z.enum(strategyIds),
    places: z
      .array(
        point.extend({ squad: z.string().min(1).max(16), dir: z.number().int().min(0).max(15).optional() }).strict(),
      )
      .max(12)
      .default([]),
  })
  .strict();

const squads = z.array(z.string().min(1).max(16)).min(1).max(12);
const path = z.array(point).min(1).max(8);
const condition = z
  .union([
    z.object({ when: z.literal("enemy-near"), act: z.literal("attack") }).strict(),
    z.object({ when: z.literal("morale-low"), act: z.literal("retreat") }).strict(),
  ])
  .optional();

/** Only the shape: whether an order can be given now is for the engine to say. */
const orderSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("move"), squads, path, condition }).strict(),
  z.object({ type: z.literal("attack"), squads, target: z.string().min(1).max(16), condition }).strict(),
  z.object({ type: z.literal("hold"), squads, condition }).strict(),
  z
    .object({ type: z.literal("stance"), squads, stance: z.enum(["attack", "defend", "hold-fire"]), condition })
    .strict(),
  z.object({ type: z.literal("disengage"), squads, path }).strict(),
  z.object({ type: z.literal("rally"), squads }).strict(),
  z.object({ type: z.literal("skill"), squads, target: z.string().min(1).max(16).optional() }).strict(),
  z
    .object({
      type: z.literal("cast"),
      spell: z.enum(spellIds),
      at: point.optional(),
      to: point.optional(),
      squad: z.string().min(1).max(16).optional(),
    })
    .strict(),
]);

const params = z.object({ id: z.string().uuid() });
const siteSchema = z.object({ ...pointFields, siteLat: pointFields.lat, siteLng: pointFields.lng });
const lairParams = z.object({ id: z.string().min(1).max(100) });
const sinceQuery = z.object({ since: z.coerce.number().int().min(0).default(0) });
export const unauthorized = { error: "unauthorized", message: "Потрібно увійти." };
const missing = { error: "not_found", message: "Такої битви немає." };
export const invalid = (message: string) => ({ error: "invalid_input", message });

export function sendError(reply: FastifyReply, error: unknown) {
  if (!(error instanceof FieldError)) throw error;
  return reply
    .code(fieldStatusOf[error.code])
    .send({ error: error.code, message: error.message, ...(error.problem ? { problem: error.problem } : {}) });
}

/** So many ticks at once: more would look like a jump. */
const MOST_HURRY = 3;

/**
 * POST /field/battles {scenario, army, format?, squads} — call my squads to the field.
 * GET /field/home — the streets by my own castle, for a practice battle there; null before it stands.
 * GET /field/first — the streets around me, for the first battle; POST the same when I have won it.
 * GET /field/lairs/:id — who sits in a lair on the map.
 * POST /field/lairs/:id {squads, leader?} — a battle on the real streets around it; I must stand near.
 * GET /field/fort — my castle's ground, walls and garrison; PUT the same with a new plan (paid for).
 * POST /field/fort/repair — mend what a siege has broken.
 * GET /field/yard — my own walls and towers as lines and points of the map; null while their place is not known.
 * GET /field/site?lat&lng&siteLat&siteLng — how an army could get to a castle at one of the places offered to me.
 * GET /field/night — how the last night went for my castle; POST /field/night/claim takes what it brought.
 * GET /field/night/plan — who comes tonight; GET /field/night/replay — the last night to watch again.
 * GET /field/castles/:id — somebody's castle as a scout sees it, and the price of a siege.
 * POST /field/castles/:id {squads, leader?} — besiege it on its real streets; I must stand near.
 * GET /field/castles/:id/duel — who would come out of it for a friendly battle, and our score.
 * POST /field/castles/:id/duel {squads, leader?} — that battle: a copy of their army, nobody falls for good.
 * GET /field/battles/:id/stage — the ground of a battle that is not in the game's content.
 * POST /field/battles/:id/begin {doctrine, places} — they take their places and the clock starts.
 * GET /field/battles — mine: those that go on, then the latest finished.
 * GET /field/battles/:id?since= — the field as I may see it, with events after the tick `since`.
 * POST /field/battles/:id/orders {order} — an order for command points, from the next tick.
 * POST /field/battles/:id/auto {on} — let the game's commander lead my side, or take it back.
 * POST /field/battles/:id/pause {on} — the clock stands still, where nobody else is on the field.
 * POST /field/battles/:id/hurry {ticks} — the next ticks at once, where nobody else is on the field.
 * POST /field/battles/:id/leave — give up the field: a defeat, the living come home.
 * GET /notes, POST /notes/read {last} — what happened while I was not looking.
 */
export function registerFieldRoutes(app: FastifyInstance, pool: Pool, tiles: TileSource): void {
  const log = (msg: string) => app.log.warn(msg);

  app.post("/field/battles", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = startSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Битву не почати: перевір загони."));
    try {
      const row = await startFieldBattle(pool, tiles, request.player.id, body.data as FieldStart, log);
      return reply.code(201).send({ battle: replyOf(row) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/home", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      return { home: await homeField(pool, tiles, request.player.id, log) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/first", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      return { map: await firstField(pool, tiles, request.player.id, log) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/first", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return { loot: await giveLesson(pool, request.player.id) };
  });

  app.get("/field/lairs/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = lairParams.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    try {
      return { lair: await previewLair(pool, request.player.id, id.data.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/lairs/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = lairParams.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = attackSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Битву не почати: перевір загони."));
    try {
      const row = await attackLair(pool, tiles, request.player.id, id.data.id, body.data, { log });
      return reply.code(201).send({ battle: replyOf(row) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/fort", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      await settleSieges(pool, { owner: request.player.id });
      return { fort: await getFort(pool, tiles, request.player.id, log) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put("/field/fort", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = fortSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Незрозумілий план укріплень."));
    try {
      await settleSieges(pool, { owner: request.player.id });
      return { fort: await saveFort(pool, tiles, request.player.id, body.data as FortPlan) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/yard", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      return { yard: await yardOnMap(pool, tiles, request.player.id, log) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/site", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const query = siteSchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send(invalid("Потрібно знати, де ти і яке місце обираєш."));
    const { lat, lng, siteLat, siteLng } = query.data;
    try {
      return await siteGround(pool, tiles, request.player.id, { lat, lng }, { lat: siteLat, lng: siteLng });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/fort/repair", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      await settleSieges(pool, { owner: request.player.id });
      return { fort: await repairFort(pool, tiles, request.player.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/night", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      await settleSieges(pool, { owner: request.player.id });
      return { night: await getNight(pool, tiles, request.player.id, { log }) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/night/plan", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      await settleSieges(pool, { owner: request.player.id });
      return { plan: await planNight(pool, tiles, request.player.id, { log }) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/night/replay", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      return await replayNight(pool, request.player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/night/claim", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      return { night: await claimNight(pool, request.player.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/castles/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    try {
      await settleSieges(pool, { id: id.data.id });
      return { castle: await previewCastle(pool, tiles, request.player.id, id.data.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/castles/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = siegeSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Битву не почати: перевір загони."));
    try {
      await settleSieges(pool, { id: id.data.id });
      const row = await besiegeCastle(pool, tiles, request.player.id, id.data.id, body.data, { log });
      return reply.code(201).send({ battle: replyOf(row) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/castles/:id/duel", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    try {
      return { duel: await previewDuel(pool, request.player.id, id.data.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/castles/:id/duel", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = attackSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Битву не почати: перевір загони."));
    try {
      const row = await startDuel(pool, tiles, request.player.id, id.data.id, body.data, { log });
      return reply.code(201).send({ battle: replyOf(row) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/battles/:id/stage", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    try {
      return await stageReply(pool, request.player.id, id.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/field/battles", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const viewer = request.player.id;
    return { battles: (await listFieldBattles(pool, viewer)).map((row) => summaryOf(row, viewer)) };
  });

  app.get("/field/battles/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const [id, query] = [params.safeParse(request.params), sinceQuery.safeParse(request.query)];
    if (!id.success) return reply.code(404).send(missing);
    if (!query.success) return reply.code(400).send(invalid("since — номер тіку."));
    try {
      const row = await lookAtFieldBattle(pool, request.player.id, id.data.id);
      return { battle: replyOf(row, query.data.since, undefined, request.player.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/begin", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = beginSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібні доктрина й місця загонів."));
    try {
      const row = await beginFieldBattle(pool, request.player.id, id.data.id, body.data as FieldBegin);
      return { battle: replyOf(row) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/orders", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const [body, query] = [
      z.object({ order: orderSchema }).safeParse(request.body),
      sinceQuery.safeParse(request.query),
    ];
    if (!body.success || !query.success) return reply.code(400).send(invalid("Незрозумілий наказ."));
    try {
      const row = await orderFieldBattle(pool, request.player.id, id.data.id, body.data.order as FieldOrder);
      return { battle: replyOf(row, query.data.since) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/auto", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = z.object({ on: z.boolean() }).safeParse(request.body);
    const query = sinceQuery.safeParse(request.query);
    if (!body.success || !query.success) return reply.code(400).send(invalid("Потрібно on: true або false."));
    try {
      const row = await setFieldAuto(pool, request.player.id, id.data.id, body.data.on);
      return { battle: replyOf(row, query.data.since) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/pause", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = z.object({ on: z.boolean() }).safeParse(request.body);
    const query = sinceQuery.safeParse(request.query);
    if (!body.success || !query.success) return reply.code(400).send(invalid("Потрібно on: true або false."));
    try {
      const row = await pauseFieldBattle(pool, request.player.id, id.data.id, body.data.on);
      return { battle: replyOf(row, query.data.since) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/hurry", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    const body = z.object({ ticks: z.number().int().min(1).max(MOST_HURRY) }).safeParse(request.body);
    const query = sinceQuery.safeParse(request.query);
    if (!body.success || !query.success) return reply.code(400).send(invalid(`ticks: від 1 до ${MOST_HURRY}.`));
    try {
      const row = await hurryFieldBattle(pool, request.player.id, id.data.id, body.data.ticks);
      return { battle: replyOf(row, query.data.since) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/field/battles/:id/leave", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const id = params.safeParse(request.params);
    if (!id.success) return reply.code(404).send(missing);
    try {
      return { battle: replyOf(await leaveFieldBattle(pool, request.player.id, id.data.id)) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/notes", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return { notes: await listNotes(pool, request.player.id) };
  });

  app.post("/notes/read", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = z.object({ last: z.number().int().min(0) }).safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібен номер останньої прочитаної."));
    await readNotes(pool, request.player.id, body.data.last);
    return { notes: await listNotes(pool, request.player.id) };
  });
}
