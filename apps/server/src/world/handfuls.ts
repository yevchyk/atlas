import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type HandfulResult,
  type HandfulRules,
  handfulMark,
  handfulOf,
  handfulRulesSchema,
  type ProducingObject,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { type Pool, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { loadReach } from "../location/reach";
import { addPlayerXp } from "../player/levels";
import { loadChestRules } from "./chests";
import { currentPeriod } from "./generation";
import { loadObjectsConfig } from "./objects-config";

const file = fileURLToPath(new URL("../../../../content/world/handfuls.json", import.meta.url));
let cached: HandfulRules | undefined;
export function loadHandfulRules(): HandfulRules {
  cached ??= handfulRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

export class HandfulError extends Error {
  constructor(
    public readonly code: "not_found" | "already_taken" | "bag_full" | "location_required" | "too_far",
    message: string,
  ) {
    super(message);
  }
}
const statusOf: Record<HandfulError["code"], number> = {
  not_found: 404,
  already_taken: 409,
  bag_full: 409,
  location_required: 409,
  too_far: 403,
};

interface Taken {
  marks: ReadonlySet<number>;
  left: number;
}

const takenOf = (marks: readonly number[]): Taken => ({
  marks: new Set(marks),
  left: Math.max(0, loadHandfulRules().perPeriod - marks.length),
});

/** What the player has already taken in this period, and how much more there is to take. */
export async function handfulsTaken(pool: Pool, playerId: string, period: number): Promise<Taken> {
  const { rows } = await pool.query<{ marks: number[] }>(
    "SELECT marks FROM player_handfuls WHERE player_id = $1 AND period = $2",
    [playerId, period],
  );
  return takenOf(rows[0]?.marks ?? []);
}

/** What a place still has for this player's hand; nothing when it has been emptied or gives nothing. */
export const handfulFor = (playerId: string, object: ProducingObject, taken: Taken) =>
  taken.left > 0 && !taken.marks.has(handfulMark(playerId, object.id))
    ? handfulOf(object, loadObjectsConfig().config.objects, loadHandfulRules())
    : null;

/** Takes a handful from a mill, a mine or a fair the player stands at: once a period from each, not from all of them. */
export async function takeHandful(pool: Pool, playerId: string, id: string, now = Date.now()): Promise<HandfulResult> {
  const [rules, period] = [loadHandfulRules(), currentPeriod(now)];
  const { rows } = await pool.query<ProducingObject & { cell: string; period: number }>(
    "SELECT id, kind, level, cell, period FROM world_objects WHERE id = $1",
    [id],
  );
  const place = rows[0];
  const gained = place && handfulOf(place, loadObjectsConfig().config.objects, rules);
  if (!place || !gained || place.period !== period) throw new HandfulError("not_found", "Тут уже нічого немає.");
  const problem = await presenceProblem(pool, playerId, place.cell, {
    maxAgeMinutes: loadChestRules().presence.maxLocationAgeMinutes,
    maxSteps: loadReach().cellSteps,
  });
  if (problem === "location_required")
    throw new HandfulError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  if (problem) throw new HandfulError(problem, "Підійди ближче.");
  const left = await withTransaction(pool, async (client) => {
    await client.query("INSERT INTO player_handfuls (player_id, period) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
      playerId,
      period,
    ]);
    const locked = await client.query<{ period: number; marks: number[] }>(
      "SELECT period, marks FROM player_handfuls WHERE player_id = $1 FOR UPDATE",
      [playerId],
    );
    const before = locked.rows[0]?.period === period ? (locked.rows[0]?.marks ?? []) : [];
    const mark = handfulMark(playerId, id);
    if (before.length >= rules.perPeriod) throw new HandfulError("bag_full", "Торба повна. Завтра буде ще.");
    if (before.includes(mark)) throw new HandfulError("already_taken", "Свою жменю тут уже взято. Завтра буде ще.");
    const marks = [...before, mark];
    await client.query("UPDATE player_handfuls SET period = $2, marks = $3 WHERE player_id = $1", [
      playerId,
      period,
      marks,
    ]);
    // No word in the journal about where: it would become a map of somebody's walks.
    await changeWalletInTransaction(client, playerId, gained, { reason: "handful" });
    await addPlayerXp(client, playerId, rules.xp);
    return takenOf(marks).left;
  });
  return { gained, left };
}

/** POST /world/places/:id/handful — what a mill, a mine or a fair has for a hand that has come to it. */
export function registerHandfulRoutes(app: FastifyInstance, pool: Pool): void {
  app.post<{ Params: { id: string } }>("/world/places/:id/handful", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await takeHandful(pool, request.player.id, request.params.id);
    } catch (error) {
      if (!(error instanceof HandfulError)) throw error;
      return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message });
    }
  });
}
