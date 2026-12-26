import type { GuardPreview, LairAttack } from "@atlas/battle/field";
import {
  cellCenter,
  cellOf,
  distanceMeters,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  type Guard,
  type GuardChange,
  guardAt,
  guardCall,
  guarded,
  guardSeen,
  type PlayerNation,
  readSightId,
  type Sight,
  sameGuard,
  seededGuard,
  sightsOf,
  type Troop,
  type WalletChanges,
} from "@atlas/shared";
import { dayNumber, drillsPaid } from "../army/service";
import { loadBattleConfig } from "../battles/config";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { loadReach } from "../location/reach";
import { getPlayerCell } from "../location/store";
import { addPlayerXp } from "../player/levels";
import { loadGuards } from "../world/guards-config";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { fieldAt } from "./place";
import type { FieldBattleRow } from "./service";
import { contextOf, headCount, launch, nationNames, newSeed, PLACE_LANE } from "./start";
import { pointsOf, type TileSource, tilesAround } from "./tiles";

/**
 * «Варта»: neighbours change the guard at the sights of their city. The server knows which nation stands where and
 * since when, and never who has put it there.
 */

// ---------------------------------------------------------------------------------------------------
// The sights

/** Metres: a sight on the edge of two tiles may be read a little aside. */
const ASIDE = 150;
/** Sights the map has confirmed, by the ids phones know them by. */
const confirmed = new Map<string, Sight>();
const MOST_CONFIRMED = 2000;

/** A sight with a guard. The phone only names it; the map says whether it is there. */
async function sightAt(tiles: TileSource, id: string): Promise<Sight> {
  const { rules, sights } = loadGuards();
  const known = rules.on ? confirmed.get(id) : undefined;
  if (known) return known;
  const asked = readSightId(id);
  if (!rules.on || !asked) throw new FieldError("not_found", "Тут варта не стоїть.");
  const got = await Promise.all(tilesAround(asked.at, ASIDE).map(async (at) => ({ at, data: await tiles(at) }))).catch(
    () => {
      throw new FieldError("no_ground", "Мапа зараз мовчить. Спробуй за хвилину.");
    },
  );
  const away = (s: Sight) => distanceMeters(s.at, asked.at);
  const [sight] = sightsOf(
    got.flatMap(({ at, data }) => (data ? pointsOf(at, data) : [])),
    sights,
  )
    .filter((s) => readSightId(s.id)?.name === asked.name && away(s) < ASIDE)
    .sort((a, b) => away(a) - away(b));
  if (!sight || !guarded(sight, rules)) throw new FieldError("not_found", "Тут варта не стоїть.");
  if (confirmed.size >= MOST_CONFIRMED) confirmed.clear();
  confirmed.set(id, sight);
  return sight;
}

/** Whoever wants to do something there must be there. */
async function awayFrom(pool: Pool, playerId: string, sight: Sight): Promise<FieldError | null> {
  const problem = await presenceProblem(pool, playerId, cellOf(sight.at), {
    maxAgeMinutes: loadBattleConfig().timing.startLocationMaxAgeMinutes,
    maxSteps: loadReach().cellSteps,
  });
  if (problem === "too_far") return new FieldError(problem, "Підійди ближче: варту міняють на місці.");
  if (problem) return new FieldError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Who stands there

interface GuardRow {
  sight: string;
  nation: PlayerNation | null;
  strength: number | null;
  seen_nation: PlayerNation | null;
  seen_strength: number | null;
  changed_at: Date;
}
const guardOf = (nation: PlayerNation | null, strength: number | null): Guard | null =>
  nation && strength ? { nation, strength } : null;
const changeOf = (row: GuardRow): GuardChange => ({
  now: guardOf(row.nation, row.strength),
  before: guardOf(row.seen_nation, row.seen_strength),
  at: row.changed_at.getTime(),
});

async function readChange(db: Pool | PoolClient, sight: string): Promise<GuardChange | null> {
  const { rows } = await db.query<GuardRow>("SELECT * FROM guards WHERE sight = $1", [sight]);
  return rows[0] ? changeOf(rows[0]) : null;
}

export interface GuardTurn {
  before: Guard | null;
  after: Guard | null;
}

/**
 * `turn` says who stands at a sight after whoever stands there now; the same guard back means nothing has happened.
 * Two who come at once go one after another. The army of the player is always locked before the sight.
 */
async function changeGuard(
  client: PoolClient,
  sight: Pick<Sight, "id" | "at">,
  now: number,
  turn: (guard: Guard | null) => Guard | null,
): Promise<GuardTurn> {
  const { rules } = loadGuards();
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`guard:${sight.id}`]);
  const change = await readChange(client, sight.id);
  const before = guardAt(sight.id, change, now, rules);
  const after = turn(before);
  if (after === before) return { before, after };
  const seen = guardSeen(sight.id, change, now, rules);
  await client.query(
    `INSERT INTO guards (sight, location, nation, strength, seen_nation, seen_strength, changed_at)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, $5, $6, $7, $8)
     ON CONFLICT (sight) DO UPDATE SET nation = EXCLUDED.nation, strength = EXCLUDED.strength,
       seen_nation = EXCLUDED.seen_nation, seen_strength = EXCLUDED.seen_strength, changed_at = EXCLUDED.changed_at`,
    [
      sight.id,
      sight.at.lng,
      sight.at.lat,
      after?.nation ?? null,
      after?.strength ?? null,
      seen?.nation ?? null,
      seen?.strength ?? null,
      new Date(now),
    ],
  );
  return { before, after };
}

/** What the city knows about its guard around a player, where it is not as it would be by itself. */
export async function newsOfGuards(
  pool: Pool,
  playerId: string,
  now = gameNow(),
): Promise<Array<{ sight: string; guard: Guard | null }>> {
  const { rules } = loadGuards();
  const here = rules.on ? await getPlayerCell(pool, playerId) : null;
  if (!here) return [];
  const { lat, lng } = cellCenter(here.cell);
  const { rows } = await pool.query<GuardRow>(
    `SELECT * FROM guards
     WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
     ORDER BY changed_at DESC LIMIT 500`,
    [lng, lat, rules.seeMetres],
  );
  return rows.flatMap((row) => {
    const guard = guardSeen(row.sight, changeOf(row), now, rules);
    // The phone would say the same by itself, and a word about it would tell that something has just changed.
    return sameGuard(guard, seededGuard(row.sight, now, rules)) ? [] : [{ sight: row.sight, guard }];
  });
}

// ---------------------------------------------------------------------------------------------------
// The player there

interface Stander {
  nation: PlayerNation;
  drill_day: number;
  drill_count: number;
  guard_day: number;
  guard_count: number;
}

async function standerOf(db: Pool | PoolClient, playerId: string, lock = false): Promise<Stander> {
  const { rows } = await db.query<Stander>(
    `SELECT nation, drill_day, drill_count, guard_day, guard_count FROM army_players
     WHERE player_id = $1${lock ? " FOR UPDATE" : ""}`,
    [playerId],
  );
  if (!rows[0]) throw new FieldError("no_nation", "Спершу обери, за кого ти.");
  return rows[0];
}

const stoodToday = (p: Stander, now: number): number => (p.guard_day === dayNumber(now) ? p.guard_count : 0);

/** The guard as an army: every nation has its own, and strength is only its size. */
function armyOf(guard: Guard, troops: Record<string, Troop>) {
  const { rules } = loadGuards();
  const worth = rules.worth[guard.strength - 1] ?? (rules.worth.at(-1) as number);
  return {
    name: rules.names[guard.nation] ?? nationNames[guard.nation],
    worth,
    squads: enemyOfWorth(rules.armies[guard.nation] ?? [], troops, worth),
  };
}

/** Who stands at a sight. Whoever is there sees them; from afar only the news of the city are known. */
export async function lookAtSight(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  id: string,
  now = gameNow(),
): Promise<GuardPreview> {
  const { rules } = loadGuards();
  const player = await standerOf(pool, playerId);
  const sight = await sightAt(tiles, id);
  const away = await awayFrom(pool, playerId, sight);
  const guard = (away ? guardSeen : guardAt)(sight.id, await readChange(pool, sight.id), now, rules);
  const { troops } = await contextOf(pool);
  const army = guard && guard.nation !== player.nation ? armyOf(guard, troops) : null;
  const pays = drillsPaid(player, now) < loadFieldContent().campaign.paidDrillsPerDay;
  return {
    sight: sight.id,
    name: sight.name,
    guard,
    nation: player.nation,
    call: guard && guardCall(sight, guard, player.nation, now, rules),
    foe: army && {
      name: army.name,
      squads: army.squads.map(({ troop, count }) => ({ troop, count: count ?? troops[troop]?.count ?? 1 })),
      worth: army.worth,
      format: rules.format,
      loot: pays ? rules.win : {},
    },
    left: Math.max(0, rules.perDay - stoodToday(player, now)),
    problem: away?.message ?? null,
  };
}

/** Stands where nobody does, or makes the guard of one's own nation stronger. */
export async function standGuard(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  id: string,
  now = gameNow(),
): Promise<GuardTurn & { wallet: WalletChanges; left: number }> {
  const { rules } = loadGuards();
  const sight = await sightAt(tiles, id);
  const away = await awayFrom(pool, playerId, sight);
  if (away) throw away;
  return withTransaction(pool, async (client) => {
    const player = await standerOf(client, playerId, true);
    const times = stoodToday(player, now) + 1;
    if (times > rules.perDay) {
      throw new FieldError("enough_today", "На сьогодні досить варти. Приходь завтра.");
    }
    const turn = await changeGuard(client, sight, now, (guard) => {
      if (guard && guard.nation !== player.nation) throw new FieldError("other_guard", "Тут уже стоїть чужа варта.");
      if (guard && guard.strength >= rules.worth.length) {
        throw new FieldError("guard_full", "Міцнішої варти не буває.");
      }
      return { nation: player.nation, strength: (guard?.strength ?? 0) + 1 };
    });
    const price = Object.fromEntries(Object.entries(rules.raise).map(([r, n]) => [r, -(n ?? 0)])) as WalletChanges;
    const wallet = turn.before ? price : rules.stand;
    try {
      // The journal of the purse does not say where.
      await changeWalletInTransaction(client, playerId, wallet, { reason: "guard" });
    } catch (error) {
      if (!(error instanceof InsufficientResourcesError)) throw error;
      throw new FieldError("insufficient_resources", "Не вистачає золота.");
    }
    await addPlayerXp(client, playerId, rules.xp.stand);
    await client.query("UPDATE army_players SET guard_day = $2, guard_count = $3 WHERE player_id = $1", [
      playerId,
      dayNumber(now),
      times,
    ]);
    return { ...turn, wallet, left: rules.perDay - times };
  });
}

/** Calls out somebody else's guard on the streets around the sight. Nobody falls for good. */
export async function challengeGuard(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  id: string,
  { squads, leader }: LairAttack,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<FieldBattleRow> {
  const { rules } = loadGuards();
  const { maps } = loadFieldContent();
  const { nation } = await standerOf(pool, playerId);
  const sight = await sightAt(tiles, id);
  const away = await awayFrom(pool, playerId, sight);
  if (away) throw away;
  const guard = guardAt(sight.id, await readChange(pool, sight.id), now, rules);
  if (!guard) throw new FieldError("own_guard", "Тут нікого немає: стань на варту без бою.");
  if (guard.nation === nation) throw new FieldError("own_guard", "Тут стоїть твоя сторона.");

  const context = await contextOf(pool);
  // Fighters are counted before the map is asked for: a wrong army should not make anybody wait.
  headCount(squads, context.troops);
  const foe = armyOf(guard, context.troops);
  const place = await fieldAt(
    pool,
    tiles,
    { key: `guard:${sight.id}`, name: sight.name, ...sight.at, lane: PLACE_LANE },
    log,
  );
  const map = place?.map ?? (maps.get(rules.field) as FieldMap);
  const scenario: FieldScenario = {
    id: "guard",
    name: `${foe.name}, ${sight.name}`,
    about: "Після бою всі встають і йдуть додому.",
    map: map.id,
    format: rules.format,
    foeShare: 100,
    player: "attacker",
    attacker: { name: nationNames[nation], doctrine: "defensive", squads: [] },
    defender: { name: foe.name, doctrine: rules.doctrine, squads: foe.squads },
    structures: [],
  };
  return launch(pool, playerId, context, {
    kind: "guard",
    target: sight.id,
    scenario,
    made: true,
    map,
    placeId: place?.id ?? null,
    seed: newSeed(),
    own: { squads, leader },
  });
}

/**
 * A battle for a sight is over. A victory puts the player's nation there; a defeat that has cost the guard enough
 * takes some of its strength, so a strong one can be worn down together.
 */
export async function settleGuard(
  client: PoolClient,
  sight: string,
  fight: { own: PlayerNation /** Somebody of the guard. */; met: string; won: boolean; worn: number },
  now: number,
): Promise<GuardTurn | undefined> {
  const { rules } = loadGuards();
  const at = readSightId(sight)?.at;
  if (!at) return undefined;
  return changeGuard(client, { id: sight, at }, now, (guard) => {
    if (fight.won) {
      const strength = guard?.nation === fight.own ? guard.strength + 1 : 1;
      return { nation: fight.own, strength: Math.min(rules.worth.length, strength) };
    }
    // Others may have come here meanwhile: only those who fought are tired.
    const same = guard && rules.armies[guard.nation]?.some((s) => s.troop === fight.met);
    if (!same || fight.worn < rules.wear) return guard;
    return guard.strength > 1 ? { ...guard, strength: guard.strength - 1 } : null;
  });
}
