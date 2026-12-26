import { randomUUID } from "node:crypto";
import {
  type CastleSitesView,
  type CastleView,
  type CellId,
  cellCenter,
  cellOf,
  distanceMeters,
  type LatLng,
  offsetMeters,
  type PlayerNation,
  type PublicCastleView,
  parentCell,
  relocateAfter,
  seedFromString,
} from "@atlas/shared";
import { isBesieged } from "../battles/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { presenceProblem } from "../location/presence";
import { forbiddenZonesAt, placeInCell } from "../world/forbidden";
import { loadForbiddenConfig } from "../world/forbidden-config";
import { grantStartingBuildings } from "./buildings";
import { loadCastleRules } from "./config";
import { CastleError } from "./errors";
import { nameOf } from "./names";
import { yardCorners, yardMetres } from "./yard";

export { CastleError } from "./errors";

interface CastleRow {
  id: string;
  name: string | null;
  faction: string;
  lat: number;
  lng: number;
  placed_at: Date;
  moves: number;
}

const selectCastle = `SELECT id, name, faction, ST_Y(public_location) AS lat, ST_X(public_location) AS lng, placed_at,
  moves FROM castles`;

function toView(row: CastleRow): CastleView {
  const rules = loadCastleRules();
  return {
    id: row.id,
    name: nameOf(row),
    faction: row.faction,
    lat: row.lat,
    lng: row.lng,
    placedAt: row.placed_at.toISOString(),
    relocateAfter: new Date(relocateAfter(row.placed_at.getTime(), row.moves, rules)).toISOString(),
  };
}

export async function getCastle(pool: Pool, playerId: string): Promise<CastleView | null> {
  const { rows } = await pool.query<CastleRow>(`${selectCastle} WHERE owner_id = $1`, [playerId]);
  return rows[0] ? toView(rows[0]) : null;
}

/** Checks that the player is where they say. Returns the cell they stand in. */
async function checkPresence(pool: Pool, playerId: string, point: LatLng): Promise<CellId> {
  const rules = loadCastleRules();
  const cell = cellOf(point);
  const problem = await presenceProblem(pool, playerId, cell, {
    maxAgeMinutes: rules.presence.maxLocationAgeMinutes,
    maxSteps: rules.presence.placeMaxCellSteps,
  });
  if (problem === "location_required")
    throw new CastleError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  if (problem === "too_far") throw new CastleError(problem, "Замок ставлять там, де стоїш.");
  return cell;
}

/** Checks the player may build here: present, not in a forbidden zone. Returns the cell they stand in. */
async function checkSpot(pool: Pool, playerId: string, point: LatLng): Promise<CellId> {
  const cell = await checkPresence(pool, playerId, point);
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

/** So many places are looked at before a district counts as full. */
const TRIES = 24;

/**
 * Where everyone may see the castle: allowed points of the coarser cell around the owner's cell,
 * fixed by `seedKey`. Knowing one tells another player only the coarse cell, never the address.
 */
async function publicPoints(pool: Pool, cell: CellId, seedKey: string): Promise<LatLng[]> {
  const rules = loadCastleRules();
  const coarse = parentCell(cell, rules.publicResolution);
  const { points } = await placeInCell(pool, coarse, { count: TRIES, seed: seedFromString(seedKey) });
  if (points.length === 0) {
    throw new CastleError("forbidden_zone", "Поруч немає вільного місця. Спробуй в іншому кварталі.");
  }
  return points;
}

/** Those of the points with no other castle too close to them, in the same order. */
async function withRoom(db: Pool | PoolClient, points: readonly LatLng[], ownId: string | null): Promise<LatLng[]> {
  const { rows } = await db.query<LatLng>(
    `SELECT p.lat, p.lng FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS p (lat, lng, place)
     WHERE NOT EXISTS (
       SELECT 1 FROM castles c
       WHERE ($4::uuid IS NULL OR c.id <> $4::uuid)
         AND ST_DWithin(c.public_location::geography, ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography, $3)
     )
     ORDER BY p.place`,
    [points.map((p) => p.lat), points.map((p) => p.lng), loadCastleRules().minDistanceMeters, ownId],
  );
  return rows;
}

const crowded = () => new CastleError("too_close", "Тут уже тісно від замків. Спробуй в іншому кварталі.");

/**
 * Where the castle goes: the place the player has chosen, otherwise the first with room. Friends from one house both
 * have a castle: only on the map they stand apart. Run under the castles lock.
 */
async function roomAt(
  client: PoolClient,
  points: readonly LatLng[],
  ownId: string | null,
  site?: LatLng,
): Promise<LatLng> {
  if (!site) {
    const [first] = await withRoom(client, points, ownId);
    if (!first) throw crowded();
    return first;
  }
  // Only a place the game has offered: somebody's door is not to be had by asking for it.
  const [chosen] = await withRoom(
    client,
    points.filter((p) => distanceMeters(p, site) < 1),
    ownId,
  );
  if (!chosen) throw new CastleError("site_gone", "Це місце щойно зайняли. Обери інше.");
  return chosen;
}

/**
 * The same question has the same answer until the castle is founded or moved, so that a player gets the very place
 * they have seen, and cannot ask again and again for a better one. Nothing in it tells the player's own cell.
 */
const siteSeed = (playerId: string, cell: CellId, current: CastleView | null): string =>
  `sites:${playerId}:${parentCell(cell, loadCastleRules().publicResolution)}:${current?.placedAt ?? "new"}`;

/** Places for a player's castle around where they stand, to found it at or to move it to. */
export async function castleSites(
  pool: Pool,
  playerId: string,
  point: LatLng,
  now = gameNow(),
): Promise<CastleSitesView> {
  const { offered, apartMeters } = loadCastleRules().sites;
  const current = await getCastle(pool, playerId);
  if (current) checkCooldown(current, now);
  const cell = await checkPresence(pool, playerId, point);
  const points = await publicPoints(pool, cell, siteSeed(playerId, cell, current));
  const sites: LatLng[] = [];
  for (const p of await withRoom(pool, points, current?.id ?? null)) {
    const apart = [...sites, ...(current ? [current] : [])].every((s) => distanceMeters(s, p) >= apartMeters);
    if (apart && sites.length < offered) sites.push({ lat: p.lat, lng: p.lng });
  }
  if (sites.length === 0) throw crowded();
  return { sites };
}

function checkCooldown(castle: CastleView, now: number): void {
  if (now >= Date.parse(castle.relocateAfter)) return;
  throw new CastleError("relocate_cooldown", "Замок переносять рідко. Ще не час.", { after: castle.relocateAfter });
}

/** Castles are placed rarely: one lock for all of them keeps the distance rule race-free. */
const lockCastles = (client: PoolClient) => client.query("SELECT pg_advisory_xact_lock(hashtext('castles'))");

/** The castle belongs to the nation of its owner. */
async function factionOf(pool: Pool, playerId: string): Promise<string> {
  const { rows } = await pool.query<{ nation: PlayerNation }>("SELECT nation FROM army_players WHERE player_id = $1", [
    playerId,
  ]);
  if (!rows[0]) throw new CastleError("no_nation", "Спершу обери, за кого ти.");
  return loadCastleRules().nations[rows[0].nation];
}

/**
 * Places the player's castle where they stand, in the faction of their nation unless another one is named. With a
 * `site` it goes to that one of the offered places, and what lies at the player's own feet does not matter.
 */
export async function placeCastle(
  pool: Pool,
  playerId: string,
  point: LatLng,
  wanted?: string,
  now = gameNow(),
  site?: LatLng,
): Promise<CastleView> {
  const rules = loadCastleRules();
  const faction = wanted ?? (await factionOf(pool, playerId));
  if (!rules.factions.includes(faction)) {
    throw new CastleError("unknown_faction", "Такої сторони немає.", { factions: rules.factions });
  }
  if (await getCastle(pool, playerId)) throw new CastleError("castle_exists", "У тебе вже є замок.");
  const cell = await (site ? checkPresence : checkSpot)(pool, playerId, point);
  const id = randomUUID();
  const points = await publicPoints(pool, cell, site ? siteSeed(playerId, cell, null) : `castle:${id}:${now}`);
  const center = cellCenter(cell);

  await withTransaction(pool, async (client) => {
    await lockCastles(client);
    const shown = await roomAt(client, points, null, site);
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

/** Moves the player's castle to where they stand now: the first time at will, then once per cooldown. */
export async function relocateCastle(
  pool: Pool,
  playerId: string,
  point: LatLng,
  now = gameNow(),
  site?: LatLng,
): Promise<CastleView> {
  const current = await getCastle(pool, playerId);
  if (!current) throw new CastleError("no_castle", "Спершу заклади замок.");
  checkCooldown(current, now);
  const cell = await (site ? checkPresence : checkSpot)(pool, playerId, point);
  const points = await publicPoints(
    pool,
    cell,
    site ? siteSeed(playerId, cell, current) : `castle:${current.id}:${now}`,
  );
  const center = cellCenter(cell);

  await withTransaction(pool, async (client) => {
    await lockCastles(client);
    // Nobody comes to the walls while they are being taken down, and nobody runs from a siege.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`siege:${current.id}`]);
    if (await isBesieged(client, current.id)) {
      throw new CastleError("besieged", "Замок в облозі. Перенести його можна, коли вона скінчиться.");
    }
    const shown = await roomAt(client, points, current.id, site);
    // Asked twice at once, it moves once. The time in the view has no parts of a millisecond.
    const { rowCount } = await client.query(
      `UPDATE castles SET cell = $2, cell_center = ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
         public_location = ST_SetSRID(ST_MakePoint($5, $6), 4326), placed_at = $7, moves = moves + 1
       WHERE id = $1 AND date_trunc('milliseconds', placed_at) = $8`,
      [current.id, cell, center.lng, center.lat, shown.lng, shown.lat, new Date(now), new Date(current.placedAt)],
    );
    if (rowCount === 0) throw new CastleError("relocate_cooldown", "Замок переносять рідко. Ще не час.");
    await client.query("UPDATE castle_forts SET keep = NULL WHERE castle_id = $1", [current.id]);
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
    name: string | null;
    owner_id: string;
    owner_name: string;
    faction: string;
    lat: number;
    lng: number;
    distance: number;
    masonry: number;
    keep: (LatLng & { turn: number }) | null;
  }>(
    `WITH pt AS (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography AS g)
     SELECT c.id, c.name, c.owner_id, p.name AS owner_name, c.faction,
            ST_Y(c.public_location) AS lat, ST_X(c.public_location) AS lng,
            ST_Distance(c.public_location::geography, pt.g) AS distance, f.keep,
            GREATEST(1,
              (SELECT level FROM castle_buildings b WHERE b.castle_id = c.id AND b.building = $5),
              (SELECT max(level) FROM castle_construction b
               WHERE b.castle_id = c.id AND b.building = $5 AND b.finishes_at <= $6)) AS masonry
     FROM pt, castles c JOIN players p ON p.id = c.owner_id LEFT JOIN castle_forts f ON f.castle_id = c.id
     WHERE ST_DWithin(c.public_location::geography, pt.g, $3)
     ORDER BY distance LIMIT $4`,
    [point.lng, point.lat, radiusMeters, limit, loadFieldContent().fort.building, new Date(gameNow())],
  );
  return rows.map((row) => ({
    id: row.id,
    name: nameOf(row),
    ownerName: row.owner_name,
    faction: row.faction,
    lat: row.lat,
    lng: row.lng,
    distance: Math.round(row.distance),
    mine: row.owner_id === playerId,
    yard: yardCorners(yardMetres(row.masonry), row.keep ?? row),
  }));
}
