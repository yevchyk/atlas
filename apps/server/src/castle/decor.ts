import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  arrange,
  type Bestiary,
  type Common,
  commonOf,
  type DecorRules,
  type DecorView,
  decorRulesSchema,
  isEarned,
  type Merits,
  onShelf,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { getFinds, loadFindRules } from "../world/finds";
import { CastleError } from "./errors";
import { guestsOf } from "./visits";

const file = fileURLToPath(new URL("../../../../content/castle/decor.json", import.meta.url));
let cached: DecorRules | undefined;
export function loadDecorRules(): DecorRules {
  cached ??= decorRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

/** The day of the year where the game lives: month-day. */
function dayOfYear(now: number): string {
  const { timeZone } = loadFieldContent().night;
  const parts = new Intl.DateTimeFormat("en", { timeZone, month: "2-digit", day: "2-digit" }).formatToParts(now);
  const of = (type: "month" | "day") => parts.find((p) => p.type === type)?.value ?? "";
  return `${of("month")}-${of("day")}`;
}

interface CastleRow {
  id: string;
  decor: Common;
}

async function castleOf(db: Pool | PoolClient, playerId: string, lock = false): Promise<CastleRow> {
  const { rows } = await db.query<CastleRow>(
    `SELECT id, decor FROM castles WHERE owner_id = $1${lock ? " FOR UPDATE" : ""}`,
    [playerId],
  );
  if (!rows[0]) throw new CastleError("no_castle", "Спершу заклади замок.");
  return rows[0];
}

/** What the player has done, counted from what the game remembers anyway. */
async function deedsOf(db: Pool | PoolClient, playerId: string, castleId: string): Promise<Merits> {
  const { rows } = await db.query<Omit<Merits, "beasts" | "shelves"> & { bestiary: Bestiary | null }>(
    `SELECT (SELECT bestiary FROM army_players WHERE player_id = $1) AS bestiary,
            (SELECT count(*)::int FROM castle_nights WHERE castle_id = $2 AND held > 0) AS nights,
            (SELECT count(*)::int FROM field_battles
             WHERE player_id = $1 AND kind = 'siege' AND status = 'finished' AND winner = side) AS sieges,
            (SELECT stamps FROM players WHERE id = $1) AS stamps,
            (SELECT count(*)::int FROM (
               SELECT guest_id FROM castle_visits WHERE castle_id = $2::uuid
               UNION
               SELECT player_id FROM field_battles
               WHERE kind = 'duel' AND status = 'finished' AND target = $2::uuid::text
             ) been) AS guests`,
    [playerId, castleId],
  );
  const { bestiary, ...counted } = rows[0] as (typeof rows)[number];
  const found = await getFinds(db, playerId);
  return {
    beasts: Object.fromEntries(Object.entries(bestiary ?? {}).map(([troop, note]) => [troop, note.won])),
    ...counted,
    shelves: Object.fromEntries(
      loadFindRules().shelves.map((s) => [s.id, { have: onShelf(s, found), of: s.finds.length }]),
    ),
  };
}

export async function getDecor(db: Pool | PoolClient, playerId: string, now = gameNow()): Promise<DecorView> {
  const castle = await castleOf(db, playerId);
  const view = commonOf(loadDecorRules(), castle.decor, await deedsOf(db, playerId, castle.id), dayOfYear(now));
  return { ...view, guests: await guestsOf(db, castle.id, now) };
}

/** A device tells how many stamps it has. Which ones is nobody's business, and a new device takes none away. */
export async function countStamps(pool: Pool, playerId: string, count: number): Promise<DecorView> {
  await pool.query("UPDATE players SET stamps = GREATEST(stamps, $2) WHERE id = $1", [playerId, count]);
  return getDecor(pool, playerId);
}

/** What stands on the green of any castle today. */
export async function commonAt(
  db: Pool | PoolClient,
  castle: { id: string; owner: string; decor: Common },
  now: number,
): Promise<Common> {
  return commonOf(loadDecorRules(), castle.decor, await deedsOf(db, castle.owner, castle.id), dayOfYear(now)).places;
}

/** Puts an earned thing on a place of the common, or takes it away when there is no place. */
export function putDecor(
  pool: Pool,
  playerId: string,
  { thing, place }: { thing: string; place: number | null },
  now = gameNow(),
): Promise<DecorView> {
  const rules = loadDecorRules();
  return withTransaction(pool, async (client) => {
    const castle = await castleOf(client, playerId, true);
    const deeds = await deedsOf(client, playerId, castle.id);
    const known = commonOf(rules, castle.decor, deeds, dayOfYear(now)).things[thing];
    if (!known || (place !== null && place >= rules.places))
      throw new CastleError("no_thing", "Такого тут не ставлять.");
    if (place !== null && !isEarned(known)) throw new CastleError("not_earned", "Цю річ ще треба заслужити.");
    const decor = arrange(castle.decor, rules.places, thing, place);
    await client.query("UPDATE castles SET decor = $2 WHERE id = $1", [castle.id, JSON.stringify(decor)]);
    return { ...commonOf(rules, decor, deeds, dayOfYear(now)), guests: await guestsOf(client, castle.id, now) };
  });
}
