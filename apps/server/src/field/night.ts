import { createHash } from "node:crypto";
import {
  type BandNews,
  type FieldContext,
  type NightPlan,
  type NightReplay,
  type NightView,
  nightScenario,
  playAlone,
  presentGarrison,
  rehearsalSeed,
  strengthLeft,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  hordeOf,
  lastNight,
  type Night,
  type NightRow,
  type NightRules,
  nextNight,
  nextWave,
  nightLoot,
  type PlayerNation,
  seedFromString,
  troopWorth,
  type WalletChanges,
  waveWorth,
  whoStays,
} from "@atlas/shared";
import { bandsAtHome, honourNight } from "../army/bands";
import { lockArmy, saveArmy } from "../army/service";
import { isBesieged } from "../battles/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { breakFort, type CastleRow, findCastle, holdOf, nationOf, strongholdOf } from "./fort";
import { carryNote, type NoteText, saveNote } from "./notes";
import { contextOf } from "./start";
import type { TileSource } from "./tiles";

/** Where a tap on the note leads. */
export const NIGHT_REF = "night";
/** So many forecasts are kept: a castle is looked at far more often than it changes. */
const FORESEEN = 300;

interface Result {
  worth: number;
  /** What is left of both sides, in percent. */
  own: number;
  foe: number;
  broken: number;
  loot: WalletChanges;
  joined: Army;
  star?: BandNews;
}
interface Row extends NightRow {
  castle_id: string;
  night: string;
  horde: string;
  result: Result;
  scenario: FieldScenario | null;
  place_id: string | null;
  seed: string;
  claimed_at: Date | null;
}

const columns = "castle_id, night::text, horde, wave, held, result, scenario, place_id, seed, claimed_at";

async function latest(db: Pool | PoolClient, castleId: string): Promise<Row | null> {
  const { rows } = await db.query<Row>(
    `SELECT ${columns} FROM castle_nights WHERE castle_id = $1 ORDER BY night DESC LIMIT 1`,
    [castleId],
  );
  return rows[0] ?? null;
}

const worthOf = (squads: ReadonlyArray<{ troop: string; count?: number | undefined }>, { troops }: FieldContext) =>
  squads.reduce((sum, { troop, count }) => {
    const kind = troops[troop];
    return kind ? sum + troopWorth(kind, count) : sum;
  }, 0);

/** The horde at the walls as they stand now, with everybody of the garrison who is at home. */
async function scenarioFor(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  night: Pick<Night, "date">,
  wave: number,
  context: FieldContext,
  log?: (msg: string) => void,
) {
  const { fort, night: rules } = loadFieldContent();
  const hold = await holdOf(pool, tiles, castle, log);
  const { rows } = await pool.query<{ army: Army }>("SELECT army FROM army_players WHERE player_id = $1", [
    castle.owner_id,
  ]);
  const { squads } = presentGarrison(hold.fort.garrison, rows[0]?.army ?? {});
  const stronghold = {
    ...(await strongholdOf(pool, hold, { ...hold.fort, garrison: squads })),
    bands: await bandsAtHome(pool, castle.owner_id),
  };
  const horde = hordeOf(night, rules);
  const crowd = horde.troops.map((troop) => ({ troop }));
  const attacker = {
    name: horde.name,
    doctrine: horde.doctrine,
    squads: enemyOfWorth(crowd, context.troops, waveWorth(wave, rules)),
  };
  return { hold, horde, scenario: nightScenario(stronghold, attacker, rules.format, fort) };
}

/** Plays a night to its end, letting others at the server in between. */
async function playNight(map: FieldMap, scenario: FieldScenario, seed: number, context: FieldContext) {
  const night = playAlone(map, scenario, context, "night", seed);
  for (;;) {
    const step = night.next();
    if (step.done) return step.value;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const foreseen = new Map<string, Promise<number>>();

/**
 * How often the castle holds against this horde, as everything stands now. The nights that are rehearsed are not
 * the one that comes: that one has a seed of its own.
 */
function rehearse(map: FieldMap, scenario: FieldScenario, tries: number, context: FieldContext): Promise<number> {
  const kinds = [...scenario.attacker.squads, ...scenario.defender.squads].map((s) => context.troops[s.troop]);
  const key = createHash("sha1")
    .update(JSON.stringify([map.id, scenario, kinds, tries]))
    .digest("base64");
  const known = foreseen.get(key);
  // Asked for again: it is the last one to be forgotten.
  foreseen.delete(key);
  const held =
    known ??
    (async () => {
      let nights = 0;
      for (let i = 0; i < tries; i++) {
        const battle = await playNight(map, scenario, rehearsalSeed(i), context);
        if (battle.winner !== "attacker") nights += 1;
      }
      return nights;
    })();
  foreseen.set(key, held);
  held.catch(() => foreseen.delete(key));
  for (const old of foreseen.keys()) {
    if (foreseen.size <= FORESEEN) break;
    foreseen.delete(old);
  }
  return held;
}

/**
 * The night is over: plays it, if nobody has yet, and writes down how it went. Null when there is nothing to
 * tell: the castle is too young, somebody besieges it, or the row is already there.
 */
async function settle(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  now: number,
  log?: (msg: string) => void,
): Promise<Row | null> {
  const { night: rules } = loadFieldContent();
  const night = lastNight(now, rules);
  const last = await latest(pool, castle.id);
  if (last && last.night >= night.date) return null;
  const { rows: young } = await pool.query("SELECT 1 FROM castles WHERE id = $1 AND placed_at < $2", [
    castle.id,
    new Date(night.strikesAt),
  ]);
  // A horde that sees the fires of another army goes round.
  if (young.length === 0 || (await isBesieged(pool, castle.id))) return null;

  const context = await contextOf(pool);
  const wave = nextWave(last, rules);
  const { hold, horde, scenario } = await scenarioFor(pool, tiles, castle, night, wave, context, log);
  const seed = seedFromString(`night:${castle.id}:${night.date}`);
  const battle = await playNight(hold.place.map, scenario, seed, context);
  const won = battle.winner !== "attacker";
  const held = won ? (last?.held ?? 0) + 1 : 0;
  const standing = battle.structures.map((t) => t.hp > 0 && !t.spent);
  const result: Result = {
    worth: Math.round(worthOf(scenario.attacker.squads, context)),
    own: Math.round(strengthLeft(battle, "defender") / 10),
    foe: Math.round(strengthLeft(battle, "attacker") / 10),
    broken: standing.filter((s) => !s).length,
    loot: won ? nightLoot(wave, rules) : {},
    joined: won ? whoStays(scenario.attacker.squads, held, context.troops, rules) : {},
  };
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<Row>(
      `INSERT INTO castle_nights (castle_id, night, horde, wave, held, result, scenario, place_id, seed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING RETURNING ${columns}`,
      [
        castle.id,
        night.date,
        horde.id,
        wave,
        held,
        JSON.stringify(result),
        JSON.stringify(scenario),
        hold.place.id,
        seed,
      ],
    );
    const row = rows[0];
    if (!row) return null;
    await client.query("UPDATE castle_nights SET scenario = NULL WHERE castle_id = $1 AND night < $2", [
      castle.id,
      night.date,
    ]);
    // After a won night the townsfolk mend everything themselves.
    if (!won) await breakFort(client, castle.id, standing);
    const star = await honourNight(client, castle.owner_id, { squads: battle.squads, won }, context.troops);
    if (!star) return row;
    const told = await client.query<Row>(
      `UPDATE castle_nights SET result = $3 WHERE castle_id = $1 AND night = $2 RETURNING ${columns}`,
      [castle.id, night.date, JSON.stringify({ ...result, star })],
    );
    return told.rows[0] ?? row;
  });
}

const nameOf = (id: string, rules: NightRules) => rules.hordes.find((h) => h.id === id)?.name ?? "Орда";

function viewOf(
  row: Row,
  { best, nation }: { best: number; nation: PlayerNation },
  rules: NightRules,
): NonNullable<NightView["last"]> {
  const { worth, own, foe, broken, loot, joined, star } = row.result;
  return {
    date: row.night,
    nation,
    horde: nameOf(row.horde, rules),
    hordeId: row.horde,
    advice: rules.hordes.find((h) => h.id === row.horde)?.advice ?? "",
    won: row.held > 0,
    held: row.held,
    best,
    worth,
    own,
    foe,
    broken,
    loot,
    joined,
    ...(star ? { star } : {}),
    seen: row.claimed_at !== null,
    replay: row.scenario !== null,
  };
}

async function viewLast(pool: Pool, castle: CastleRow): Promise<NightView> {
  const { night: rules } = loadFieldContent();
  const row = await latest(pool, castle.id);
  if (!row) return { last: null };
  const { rows } = await pool.query<{ best: number }>(
    "SELECT max(held)::int AS best FROM castle_nights WHERE castle_id = $1",
    [castle.id],
  );
  const nation = await nationOf(pool, castle.owner_id);
  return { last: viewOf(row, { best: rows[0]?.best ?? 0, nation }, rules) };
}

/** How the last night went for a player's castle. Somebody without a castle sleeps well. */
export async function getNight(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<NightView> {
  const castle = loadFieldContent().night.enabled ? await findCastle(pool, "owner_id", playerId) : null;
  if (!castle) return { last: null };
  try {
    await settle(pool, tiles, castle, now, log);
  } catch (error) {
    // Without the map around the castle there is no night yet: it is played when the streets are back.
    if (!(error instanceof FieldError) || error.code !== "no_ground") throw error;
  }
  return viewLast(pool, castle);
}

async function ownCastle(pool: Pool, playerId: string): Promise<CastleRow> {
  const castle = loadFieldContent().night.enabled ? await findCastle(pool, "owner_id", playerId) : null;
  if (!castle) throw new FieldError("no_castle", "Спершу постав замок на мапі.");
  return castle;
}

/** Who comes tonight: known in the evening, so that the owner can get ready. */
export async function planNight(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<NightPlan> {
  const { night: rules } = loadFieldContent();
  const castle = await ownCastle(pool, playerId);
  await settle(pool, tiles, castle, now, log);
  const [night, last, context] = [nextNight(now, rules), await latest(pool, castle.id), await contextOf(pool)];
  const wave = nextWave(last, rules);
  const { hold, horde, scenario } = await scenarioFor(pool, tiles, castle, night, wave, context, log);
  const tries = rules.rehearsals;
  const held = await rehearse(hold.place.map, scenario, tries, context);
  const squads = scenario.attacker.squads.map(({ troop, count }) => ({
    troop,
    count: count ?? context.troops[troop]?.count ?? 1,
  }));
  return {
    strikesAt: new Date(night.strikesAt).toISOString(),
    horde: {
      id: horde.id,
      name: horde.name,
      way: horde.way,
      about: horde.about,
      advice: horde.advice,
      doctrine: horde.doctrine,
      squads,
    },
    format: rules.format,
    worth: Math.round(worthOf(squads, context)),
    own: Math.round(worthOf(scenario.defender.squads, context)),
    odds: { held, tries },
    held: last?.held ?? 0,
    loot: nightLoot(wave, rules),
    staysIn: rules.joins.every - ((last?.held ?? 0) % rules.joins.every),
  };
}

/** Everything a phone needs to play the last night again: the same rules and the same seed give the same night. */
export async function replayNight(pool: Pool, playerId: string): Promise<NightReplay> {
  const castle = await ownCastle(pool, playerId);
  const row = await latest(pool, castle.id);
  const { rows } = await pool.query<{ map: FieldMap }>("SELECT map FROM field_places WHERE id = $1", [row?.place_id]);
  const map = rows[0]?.map;
  if (!row?.scenario || !map) throw new FieldError("not_found", "Цю ніч уже не показати.");
  return { map, scenario: row.scenario, seed: Number(row.seed) };
}

/** The owner has seen the morning: what the night brought goes to the treasury and the barracks, once. */
export async function claimNight(pool: Pool, playerId: string): Promise<NightView> {
  const castle = await ownCastle(pool, playerId);
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<Row>(
      `UPDATE castle_nights SET claimed_at = now()
       WHERE castle_id = $1 AND claimed_at IS NULL
         AND night = (SELECT max(night) FROM castle_nights WHERE castle_id = $1)
       RETURNING ${columns}`,
      [castle.id],
    );
    const row = rows[0];
    if (!row) return;
    await client.query("UPDATE notes SET read_at = now() WHERE player_id = $1 AND kind = 'night' AND read_at IS NULL", [
      playerId,
    ]);
    const { loot, joined } = row.result;
    if (Object.values(loot).some((n) => (n ?? 0) > 0)) {
      await changeWalletInTransaction(client, playerId, loot, {
        reason: "night",
        ref: row.night,
        idempotencyKey: `night:${castle.id}:${row.night}`,
      });
    }
    if (Object.keys(joined).length > 0) {
      const { army } = await lockArmy(client, playerId);
      await saveArmy(client, playerId, addToArmy(army, joined));
    }
  });
  return viewLast(pool, castle);
}

const nights = (n: number): string => {
  const [one, two] = [n % 10, n % 100];
  if (one === 1 && two !== 11) return `${n} ніч`;
  return one >= 2 && one <= 4 && (two < 12 || two > 14) ? `${n} ночі` : `${n} ночей`;
};

export const morningNote = (
  { horde, held, result }: Pick<Row, "horde" | "held" | "result">,
  rules: NightRules,
): NoteText => {
  const best = result.star ? ` Відзначився загін «${result.star.name}».` : "";
  return {
    title: held > 0 ? "Замок вистояв!" : "Орда прорвалась у замок",
    text:
      held > 0
        ? `${nameOf(horde, rules)} минула, стіни тримають ${nights(held)} поспіль.${best} Здобич чекає.`
        : `${nameOf(horde, rules)}.${best} Подивись, де зламали стіну, і полагодь до вечора.`,
  };
};

/** In the morning tells everybody whose castle was visited while they slept. */
export async function morningRound(
  pool: Pool,
  tiles: TileSource,
  log: (msg: string) => void,
  now = gameNow(),
): Promise<number> {
  const { night: rules } = loadFieldContent();
  if (!rules.enabled || now < lastNight(now, rules).tellsAt) return 0;
  // Only those who still play: a session or a step on the map in the last days.
  const { rows } = await pool.query<{ owner_id: string }>(
    `SELECT c.owner_id FROM castles c
     WHERE NOT EXISTS (SELECT 1 FROM castle_nights n WHERE n.castle_id = c.id AND n.night >= $1)
       AND c.placed_at < $2
       AND EXISTS (SELECT 1 FROM player_location l WHERE l.player_id = c.owner_id AND l.updated_at > $3)`,
    [
      lastNight(now, rules).date,
      new Date(lastNight(now, rules).strikesAt),
      new Date(now - rules.awakeDays * 24 * 60 * 60 * 1000),
    ],
  );
  let told = 0;
  for (const { owner_id } of rows) {
    try {
      const castle = await findCastle(pool, "owner_id", owner_id);
      const row = castle && (await settle(pool, tiles, castle, now, log));
      if (!row) continue;
      const note = morningNote(row, rules);
      await withTransaction(pool, (client) => saveNote(client, owner_id, NIGHT_REF, note, "night"));
      carryNote(owner_id, { ...note, ref: NIGHT_REF });
      told += 1;
    } catch (error) {
      log(`the night of a castle was not played: ${(error as Error).message}`);
    }
  }
  return told;
}

const ROUND_MS = 5 * 60 * 1000;

/** Looks every few minutes whether it is morning. A round that was missed is made up for by whoever looks first. */
export function startNightWatch(pool: Pool, tiles: TileSource, log: (msg: string) => void): () => Promise<void> {
  let round: Promise<unknown> = Promise.resolve();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    round = morningRound(pool, tiles, log)
      .catch((error: Error) => log(`the morning round failed: ${error.message}`))
      .finally(() => {
        busy = false;
      });
  }, ROUND_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await round;
  };
}
