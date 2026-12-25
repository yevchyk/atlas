import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Common,
  type Guest,
  type PlayerNation,
  type PresentRules,
  presentRulesSchema,
  type YardView,
} from "@atlas/shared";
import { playerLevel } from "../cards/service";
import { gameNow } from "../clock";
import type { Pool, PoolClient } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { loadCastleRules } from "./config";
import { commonAt } from "./decor";
import { CastleError } from "./errors";

const file = fileURLToPath(new URL("../../../../content/castle/presents.json", import.meta.url));
let cached: PresentRules | undefined;
export function loadPresentRules(): PresentRules {
  cached ??= presentRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

/** Names on the list of an owner. */
const mostGuests = 50;

/** The day where the game lives: year-month-day. */
function dayOf(now: number): string {
  // Swedish dates are written the way the database reads them.
  return new Intl.DateTimeFormat("sv", { timeZone: loadFieldContent().night.timeZone }).format(now);
}

/** Whose presents stand on the table now, the latest first. */
export async function guestsOf(db: Pool | PoolClient, castleId: string, now: number): Promise<Guest[]> {
  const { rows } = await db.query<{ name: string; present: string; created_at: Date; castle: string | null }>(
    `SELECT p.name, v.present, v.created_at, home.id AS castle
     FROM castle_visits v JOIN players p ON p.id = v.guest_id LEFT JOIN castles home ON home.owner_id = v.guest_id
     WHERE v.castle_id = $1 AND v.created_at > $2 ORDER BY v.created_at DESC LIMIT $3`,
    [castleId, new Date(now - loadPresentRules().hours * 3_600_000), mostGuests],
  );
  return rows.map(({ created_at, ...guest }) => ({ ...guest, at: created_at.toISOString() }));
}

interface YardRow {
  id: string;
  owner_id: string;
  owner: string;
  decor: Common;
  nation: PlayerNation;
}

async function yardRow(db: Pool | PoolClient, castleId: string): Promise<YardRow> {
  const { rows } = await db.query<YardRow>(
    `SELECT c.id, c.owner_id, p.name AS owner, c.decor, a.nation
     FROM castles c JOIN players p ON p.id = c.owner_id JOIN army_players a ON a.player_id = c.owner_id
     WHERE c.id = $1`,
    [castleId],
  );
  if (!rows[0]) throw new CastleError("no_castle", "Цього замку вже немає.");
  return rows[0];
}

/** Somebody's yard as a guest sees it. */
export async function getYard(
  db: Pool | PoolClient,
  guestId: string,
  castleId: string,
  now = gameNow(),
): Promise<YardView> {
  const castle = await yardRow(db, castleId);
  const homes = loadFieldContent().dwellings.filter((d) => d.nation === castle.nation);
  const { rows: built } = await db.query<{ id: string; level: number }>(
    `SELECT building AS id, level FROM castle_buildings WHERE castle_id = $1
     UNION ALL SELECT dwelling, level FROM army_dwellings WHERE player_id = $2 AND dwelling = ANY($3)`,
    [castle.id, castle.owner_id, homes.map((d) => d.id)],
  );
  const { rows: mine } = await db.query(
    "SELECT 1 FROM castle_visits WHERE castle_id = $1 AND guest_id = $2 AND day = $3",
    [castle.id, guestId, dayOf(now)],
  );
  const guests = await guestsOf(db, castle.id, now);
  return {
    id: castle.id,
    owner: castle.owner,
    nation: castle.nation,
    mine: castle.owner_id === guestId,
    levels: Object.fromEntries(built.map(({ id, level }) => [id, level])),
    places: await commonAt(db, { id: castle.id, owner: castle.owner_id, decor: castle.decor }, now),
    presents: guests.slice(0, loadPresentRules().shown).map((g) => g.present),
    greeted: mine.length > 0,
    siege: castle.owner_id !== guestId && (await playerLevel(db, guestId)) >= loadCastleRules().siege.minPlayerLevel,
  };
}

/** Leaves a present on the table of somebody's yard, once a day in every yard. */
export async function leavePresent(
  db: Pool,
  guestId: string,
  castleId: string,
  present: string,
  now = gameNow(),
): Promise<YardView> {
  const castle = await yardRow(db, castleId);
  if (castle.owner_id === guestId) throw new CastleError("own_castle", "Це твій двір: гостинці тут лишають гості.");
  if (!loadPresentRules().presents.some((p) => p.id === present))
    throw new CastleError("no_thing", "Такого гостинця немає.");
  const { rowCount } = await db.query(
    `INSERT INTO castle_visits (castle_id, guest_id, day, present, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING`,
    [castle.id, guestId, dayOf(now), present, new Date(now)],
  );
  if (!rowCount) throw new CastleError("already_greeted", "Твій гостинець уже тут. Новий можна принести завтра.");
  return getYard(db, guestId, castleId, now);
}
