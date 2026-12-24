import { randomUUID } from "node:crypto";
import {
  type CastleView,
  type CellId,
  cellCenter,
  cellOf,
  type LatLng,
  offsetMeters,
  type PlayerNation,
  type PublicCastleView,
  parentCell,
  relocateAfter,
  seedFromString,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { presenceProblem } from "../location/presence";
import { forbiddenZonesAt, placeInCell } from "../world/forbidden";
import { loadForbiddenConfig } from "../world/forbidden-config";
import { grantStartingBuildings } from "./buildings";
import { loadCastleRules } from "./config";
import { CastleError } from "./errors";

export { CastleError } from "./errors";

interface CastleRow {
  id: string;
  faction: string;
  lat: number;
  lng: number;
  placed_at: Date;
}

const selectCastle = `SELECT id, faction, ST_Y(public_location) AS lat, ST_X(public_location) AS lng, placed_at
  FROM castles`;

function toView(row: CastleRow): CastleView {
  const rules = loadCastleRules();
  return {
    id: row.id,
    faction: row.faction,
    lat: row.lat,
    lng: row.lng,
    placedAt: row.placed_at.toISOString(),
    relocateAfter: new Date(relocateAfter(row.placed_at.getTime(), rules)).toISOString(),
  };
}

export async function getCastle(pool: Pool, playerId: string): Promise<CastleView | null> {
  const { rows } = await pool.query<CastleRow>(`${selectCastle} WHERE owner_id = $1`, [playerId]);
  return rows[0] ? toView(rows[0]) : null;
}

/** Checks the player may build here: present, not in a forbidden zone. Returns the cell they stand in. */
async function checkSpot(pool: Pool, playerId: string, point: LatLng): Promise<CellId> {
  const rules = loadCastleRules();
  const cell = cellOf(point);
  const problem = await presenceProblem(pool, playerId, cell, {
    maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
    maxSteps: rules.presence.placeMaxCellSteps,
  });
  if (problem === "location_required")
    throw new CastleError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  if (problem === "too_far") throw new CastleError(problem, "Замок ставлять там, де стоїш.");
  const zones = await forbiddenZonesAt(pool, point);
  if (zones.length > 0) {
    const free = await freeNear(pool, point);
    throw new CastleError("forbidden_zone", `${reasonOf(zones)}. ${free ?? "Відійди далі й спробуй знову"}.`, {
      zones,
    });
  }
  return cell;
}

/** Why a castle cannot stand here. Some reasons are not told: the game does not point at army bases. */
function reasonOf(zones: readonly string[]): string {
  const all = loadForbiddenConfig().zones.filter((z) => zones.includes(z.id));
  const told = all.every((z) => z.here) ? all[0]?.here : undefined;
  return told ? `${told}, замок не стане` : "Тут замок не стане";
}

const SIDES = [
  "північ",
  "північний схід",
  "схід",
  "південний схід",
  "південь",
  "південний захід",
  "захід",
  "північний захід",
];
const NEAR = [40, 80, 150, 250, 400];

/** The closest place to try, in words: how far and which way. */
async function freeNear(pool: Pool, point: LatLng): Promise<string | null> {
  for (const metres of NEAR) {
    const around = SIDES.map((side, i) => ({ side, at: offsetMeters(point, metres, i * 45) }));
    const zones = await Promise.all(around.map(({ at }) => forbiddenZonesAt(pool, at)));
    const free = around.find((_, i) => zones[i]?.length === 0);
    if (free) return `Можна за ${metres} м на ${free.side}`;
  }
  return null;
}

/**
 * Where everyone sees the castle: an allowed point of the coarser cell around the owner's cell,
 * fixed by `seedKey`. Knowing it tells another player only the coarse cell, never the address.
 */
async function publicPoint(pool: Pool, cell: CellId, seedKey: string): Promise<LatLng> {
  const rules = loadCastleRules();
  const coarse = parentCell(cell, rules.publicResolution);
  const spot = await placeInCell(pool, coarse, { count: 1, seed: seedFromString(seedKey) });
  const point = spot.points[0];
  if (!point) throw new CastleError("forbidden_zone", "Поруч немає вільного місця. Спробуй в іншому кварталі.");
  return point;
}

/** Throws when another castle stands closer than the rules allow. Run under the castles lock. */
async function requireRoom(client: PoolClient, cell: CellId, ownId: string | null): Promise<void> {
  const rules = loadCastleRules();
  const center = cellCenter(cell);
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM castles
     WHERE ST_DWithin(cell_center, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
       AND ($4::uuid IS NULL OR id <> $4::uuid)`,
    [center.lng, center.lat, rules.minDistanceMeters, ownId],
  );
  if ((rows[0]?.n ?? 0) > 0) {
    throw new CastleError(
      "too_close",
      `Інший замок ближче ніж ${rules.minDistanceMeters} м. Відійди трохи далі й спробуй знову.`,
    );
  }
}

/** Castles are placed rarely: one lock for all of them keeps the distance rule race-free. */
const lockCastles = (client: PoolClient) => client.query("SELECT pg_advisory_xact_lock(hashtext('castles'))");

/** The castle belongs to the nation of its owner. */
async function factionOf(pool: Pool, playerId: string): Promise<string> {
  const { rows } = await pool.query<{ nation: PlayerNation }>("SELECT nation FROM army_players WHERE player_id = $1", [
    playerId,
  ]);
  if (!rows[0]) throw new CastleError("no_nation", "Спершу обери фракцію.");
  return loadCastleRules().nations[rows[0].nation];
}

/** Places the player's castle where they stand, in the faction of their nation unless another one is named. */
export async function placeCastle(
  pool: Pool,
  playerId: string,
  point: LatLng,
  wanted?: string,
  now = gameNow(),
): Promise<CastleView> {
  const rules = loadCastleRules();
  const faction = wanted ?? (await factionOf(pool, playerId));
  if (!rules.factions.includes(faction)) {
    throw new CastleError("unknown_faction", "Такої фракції немає.", { factions: rules.factions });
  }
  if (await getCastle(pool, playerId)) throw new CastleError("castle_exists", "У тебе вже є замок.");
  const cell = await checkSpot(pool, playerId, point);
  const id = randomUUID();
  const shown = await publicPoint(pool, cell, `castle:${id}:${now}`);
  const center = cellCenter(cell);

  await withTransaction(pool, async (client) => {
    await lockCastles(client);
    await requireRoom(client, cell, null);
    try {
      await client.query(
        `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography,
                 ST_SetSRID(ST_MakePoint($7, $8), 4326), $9, $9)`,
        [id, playerId, faction, cell, center.lng, center.lat, shown.lng, shown.lat, new Date(now)],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new CastleError("castle_exists", "У тебе вже є замок.");
      throw error;
    }
    await grantStartingBuildings(client, id);
  });
  return (await getCastle(pool, playerId)) as CastleView;
}

/** Moves the player's castle to where they stand now. Allowed once per cooldown; the faction stays. */
export async function relocateCastle(
  pool: Pool,
  playerId: string,
  point: LatLng,
  now = gameNow(),
): Promise<CastleView> {
  const current = await getCastle(pool, playerId);
  if (!current) throw new CastleError("no_castle", "Спершу заклади замок.");
  if (now < Date.parse(current.relocateAfter)) {
    throw new CastleError("relocate_cooldown", "Замок переносять рідко. Ще не час.", { after: current.relocateAfter });
  }
  const cell = await checkSpot(pool, playerId, point);
  const shown = await publicPoint(pool, cell, `castle:${current.id}:${now}`);
  const center = cellCenter(cell);

  await withTransaction(pool, async (client) => {
    await lockCastles(client);
    await requireRoom(client, cell, current.id);
    await client.query(
      `UPDATE castles SET cell = $2, cell_center = ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
         public_location = ST_SetSRID(ST_MakePoint($5, $6), 4326), placed_at = $7
       WHERE id = $1`,
      [current.id, cell, center.lng, center.lat, shown.lng, shown.lat, new Date(now)],
    );
  });
  return (await getCastle(pool, playerId)) as CastleView;
}

/** Castles around a point, at their public points, nearest first. */
export async function castlesNear(
  pool: Pool,
  playerId: string,
  point: LatLng,
  radiusMeters: number,
  limit = 50,
): Promise<PublicCastleView[]> {
  const { rows } = await pool.query<{
    id: string;
    owner_id: string;
    owner_name: string;
    faction: string;
    lat: number;
    lng: number;
    distance: number;
  }>(
    `WITH pt AS (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography AS g)
     SELECT c.id, c.owner_id, p.name AS owner_name, c.faction,
            ST_Y(c.public_location) AS lat, ST_X(c.public_location) AS lng,
            ST_Distance(c.public_location::geography, pt.g) AS distance
     FROM castles c JOIN players p ON p.id = c.owner_id, pt
     WHERE ST_DWithin(c.public_location::geography, pt.g, $3)
     ORDER BY distance LIMIT $4`,
    [point.lng, point.lat, radiusMeters, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    ownerName: row.owner_name,
    faction: row.faction,
    lat: row.lat,
    lng: row.lng,
    distance: Math.round(row.distance),
    mine: row.owner_id === playerId,
  }));
}
