import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  atWonder,
  type CellId,
  type LatLng,
  regionOf,
  type Wonder,
  type WonderGift,
  type WonderRules,
  type WondersView,
  wonderGift,
  wonderRulesSchema,
} from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { ArmyError } from "../army/errors";
import { readHouses } from "../army/estate";
import { gameSources } from "../army/forge";
import { giveHouse } from "../army/houses";
import { sendArmyError } from "../army/routes";
import { freshCell, getArmy, lockArmy } from "../army/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { loadFieldContent } from "../field/content";

/** Places of power: real places of Ukraine that give a house for fighters, and the same houses near home. */

const file = fileURLToPath(new URL("../../../../content/world/wonders.json", import.meta.url));
let cached: WonderRules | undefined;
/** Reads content/world/wonders.json once per process; its houses must be in the game. */
export function loadWonders(): WonderRules {
  if (cached) return cached;
  const rules = wonderRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const { dwellings } = loadFieldContent();
  for (const w of rules.wonders) {
    const missing = w.dwellings.find((id) => !dwellings.some((d) => d.id === id));
    if (missing) throw new Error(`wonders.json: ${w.id}: no house "${missing}"`);
  }
  cached = rules;
  return cached;
}

const pointOf = ({ at }: Wonder): LatLng | null => (at ? { lat: at[0], lng: at[1] } : null);
const reachOf = (w: Wonder): number => w.metres ?? loadWonders().metres;
const comesTo = (w: Wonder, here: CellId | null): boolean => {
  const at = pointOf(w);
  return at !== null && here !== null && atWonder(here, at, reachOf(w));
};

/** The region where the player's castle stands; null without one. */
async function homeRegion(db: Pool | PoolClient, playerId: string): Promise<string | null> {
  const { rows } = await db.query<LatLng>(
    "SELECT ST_Y(public_location) AS lat, ST_X(public_location) AS lng FROM castles WHERE owner_id = $1",
    [playerId],
  );
  return rows[0] ? regionOf(rows[0], loadWonders()) : null;
}

/** Lairs the player has won, ever. */
async function lairsWon(db: Pool | PoolClient, playerId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM field_battles WHERE player_id = $1 AND kind = 'lair' AND winner = side",
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

async function presentsTaken(db: Pool | PoolClient, playerId: string): Promise<ReadonlySet<string>> {
  const { rows } = await db.query<{ wonders: string[] }>("SELECT wonders FROM army_players WHERE player_id = $1", [
    playerId,
  ]);
  return new Set(rows[0]?.wonders ?? []);
}

export async function listWonders(pool: Pool, playerId: string): Promise<WondersView> {
  const { regions, wonders, lairs } = loadWonders();
  const [home, houses, taken, won, here, { dwellings }] = await Promise.all([
    homeRegion(pool, playerId),
    readHouses(pool, playerId),
    presentsTaken(pool, playerId),
    lairsWon(pool, playerId),
    freshCell(pool, playerId),
    gameSources(pool),
  ]);
  const built = new Set(houses.keys());
  return {
    home,
    near: wonders.filter((w) => comesTo(w, here)).map((w) => w.id),
    wonders: wonders.map((w) => ({
      id: w.id,
      name: w.name,
      region: regions.find((r) => r.id === w.region)?.name ?? "",
      about: w.about,
      at: pointOf(w),
      metres: reachOf(w),
      gives: taken.has(w.id) ? null : wonderGift(w, built, dwellings),
      taken: taken.has(w.id),
      task: !w.at && w.region === home ? { won: Math.min(won, lairs), need: lairs } : null,
    })),
  };
}

/** The player has come to a place, or has done near home what stands for it: its house is theirs. */
export async function visitWonder(pool: Pool, playerId: string, id: string, now = gameNow()): Promise<WonderGift> {
  const { wonders, lairs } = loadWonders();
  const wonder = wonders.find((w) => w.id === id);
  if (!wonder) throw new ArmyError("not_found", "Такого місця немає.");
  if (wonder.at) {
    const here = await freshCell(pool, playerId);
    if (!here)
      throw new ArmyError("location_required", "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
    if (!comesTo(wonder, here)) throw new ArmyError("too_far", "Підійди ближче.");
  } else {
    if ((await homeRegion(pool, playerId)) !== wonder.region)
      throw new ArmyError("too_far", "Цей подарунок для тих, чий замок стоїть у тому краї.");
    const won = await lairsWon(pool, playerId);
    if (won < lairs) throw new ArmyError("too_few", `Переможи ще в лігвах: ${lairs - won}.`);
  }
  const { dwelling, stands } = await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const taken = await presentsTaken(client, playerId);
    if (taken.has(id)) throw new ArmyError("nobody_here", "Подарунок звідси ти вже маєш.");
    const houses = await readHouses(client, playerId);
    const { dwellings } = await gameSources(client);
    const gift = wonderGift(wonder, new Set(houses.keys()), dwellings);
    const house = dwellings.find((d) => d.id === gift);
    if (!house) throw new ArmyError("known", "Усе, що тут дають, у тебе вже збудовано.");
    const stands = await giveHouse(client, row, houses, house, now);
    await client.query("UPDATE army_players SET wonders = $2 WHERE player_id = $1", [playerId, [...taken, id].sort()]);
    return { dwelling: house.id, stands };
  });
  return { dwelling, stands, army: await getArmy(pool, playerId, now) };
}

const params = z.object({ id: z.string().min(1).max(64) });
const unauthorized = { error: "unauthorized", message: "Потрібно увійти." };

/**
 * GET /wonders — real places of Ukraine that give a house for fighters.
 * POST /wonders/:id — I am there, or have earned it near home: the house is mine.
 */
export function registerWonderRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/wonders", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return listWonders(pool, request.player.id);
  });

  app.post("/wonders/:id", async (request, reply): Promise<WonderGift | FastifyReply> => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const path = params.safeParse(request.params);
    if (!path.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібне місце." });
    try {
      return await visitWonder(pool, request.player.id, path.data.id);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });
}
