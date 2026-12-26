import type { NamedSquads, OwnSquads } from "@atlas/battle/field";
import {
  type Army,
  type ArmyView,
  addToArmy,
  type Bestiary,
  CASTLE,
  type CellId,
  cellSteps,
  type DwellingState,
  type DwellingView,
  dwellingCost,
  dwellingStock,
  GATE,
  type Holdings,
  type LatLng,
  type Muster,
  nearbyCells,
  newDwelling,
  nextBattle,
  oneOfEach,
  type Places,
  type PlayerNation,
  raiseDwelling,
  regroup,
  roomFor,
  type Settled,
  type SlotSquad,
  seedFromString,
  seenBeast,
  settle,
  slotSize,
  slotsAt,
  squadsOnField,
  type Terrain,
  type TroopDwelling,
  takeFromArmy,
  takeFromDwelling,
  type WalletChanges,
  type WildBand,
  type WildView,
  walkMeters,
  wildBandAt,
} from "@atlas/shared";
import { loadCastleRules } from "../castle/config";
import { rescuedAt, workingLevels } from "../castle/healing";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "../economy/wallet";
import { loadFieldContent } from "../field/content";
import { noteFirstFoes } from "../field/lesson";
import { loadReach } from "../location/reach";
import { getPlayerCell } from "../location/store";
import { placeInCell } from "../world/forbidden";
import { getCellTerrain } from "../world/terrain";
import { bandsAtHome, breakUp, listBands } from "./bands";
import { ArmyError } from "./errors";
import { gameSources } from "./forge";
import { listLeaders } from "./leaders";

export interface ArmyRow {
  player_id: string;
  nation: PlayerNation;
  army: Army;
  cards: string[];
  wild_cell: string | null;
  wild_at: Date | null;
  wild_turn: number;
  wild_count: number;
  drill_day: number;
  drill_count: number;
  bestiary: Bestiary;
  /** Who stood where when it was last written down; `standing` says who stands there now. */
  slots: Holdings;
}

async function findArmy(db: Pool | PoolClient, playerId: string, lock: boolean): Promise<ArmyRow | null> {
  const { rows } = await db.query<ArmyRow>(
    `SELECT player_id, nation, army, cards, wild_cell, wild_at, wild_turn, wild_count, drill_day, drill_count, bestiary, slots
     FROM army_players
     WHERE player_id = $1${lock ? " FOR UPDATE" : ""}`,
    [playerId],
  );
  return rows[0] ?? null;
}

/** Locks the player's army until the end of the transaction: every change to it goes through here. */
export async function lockArmy(client: PoolClient, playerId: string): Promise<ArmyRow> {
  const row = await findArmy(client, playerId, true);
  if (!row) throw new ArmyError("no_nation", "Спершу обери, за кого ти.");
  return row;
}

/** What a change of an army has to do with a battle, and who has been told to stand where. */
interface Change {
  /** Where the squads stand now, when it is not where they stood before. */
  slots?: Holdings;
  /** A battle that has just begun or has just ended, before its row says so. */
  begun?: string;
  ended?: string;
}

/** Everybody who must stand somewhere, and how many places each holder has. The army must be the newest one. */
async function musterOf(
  db: Pool | PoolClient,
  playerId: string,
  army: Army,
  { begun, ended }: Change = {},
  now = gameNow(),
): Promise<Muster & { barracks: number }> {
  const { slots: rules } = loadFieldContent();
  // One after another: inside a transaction there is only one connection.
  const { troops } = await gameSources(db);
  const levels = await workingLevels(db, playerId, now);
  const leaders = await listLeaders(db, playerId, now);
  const { bands } = await listBands(db, playerId);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM field_battles WHERE (player_id = $1 OR owner_id = $1) AND status = 'active'",
    [playerId],
  );
  const barracks = levels[rules.building] ?? 0;
  const { hero, castle } = slotsAt(rules, barracks);
  const battles = new Set(rows.map((r) => r.id));
  if (begun) battles.add(begun);
  if (ended) battles.delete(ended);
  return {
    barracks,
    army,
    bands: bands.filter((b) => b.battleId === null || b.battleId === ended),
    most: { ...Object.fromEntries(leaders.map((l) => [l.id, hero])), [CASTLE]: castle },
    size: slotSize(troops, rules),
    battles,
  };
}

/** Who stands where right now: nothing is written, whatever has happened since the last time is worked out. */
export async function standing(
  db: Pool | PoolClient,
  { player_id, army, slots }: Pick<ArmyRow, "player_id" | "army" | "slots">,
  now = gameNow(),
): Promise<Settled & { muster: Awaited<ReturnType<typeof musterOf>> }> {
  const muster = await musterOf(db, player_id, army, {}, now);
  return { ...settle(slots, muster), muster };
}

/** The army after a change, with everybody in their places. */
export async function saveArmy(client: PoolClient, playerId: string, army: Army, change: Change = {}): Promise<void> {
  const kept = oneOfEach(army, loadFieldContent().troops);
  const slots = change.slots ?? (await findArmy(client, playerId, false))?.slots ?? {};
  const { holdings } = settle(slots, await musterOf(client, playerId, kept, change));
  await client.query("UPDATE army_players SET army = $2, slots = $3 WHERE player_id = $1", [
    playerId,
    JSON.stringify(kept),
    JSON.stringify(holdings),
  ]);
}

/**
 * Those who defend the castle: everybody in its places who is at home. Squads with a name stay out of sieges, where
 * people die for good.
 */
export async function castleSquads(db: Pool | PoolClient, playerId: string): Promise<OwnSquads> {
  const row = await findArmy(db, playerId, false);
  if (!row) return [];
  const { holdings } = await standing(db, row);
  const nameless = (holdings[CASTLE]?.here ?? []).filter((s) => s.band === undefined);
  return squadsOnField(nameless, (await gameSources(db)).troops);
}

/** Squads with a name who stand on the walls at night: all who are at home, whoever leads them, but not at the gate. */
export async function nightWatch(db: Pool | PoolClient, playerId: string): Promise<NamedSquads> {
  const bands = await bandsAtHome(db, playerId);
  const row = bands.length > 0 ? await findArmy(db, playerId, false) : null;
  if (!row) return bands;
  const out = new Set((await standing(db, row)).gate.map((s) => s.band));
  return bands.filter((b) => !out.has(b.band.id));
}

/** The player has put the squads where they want them. Whoever is left out finds a place, or waits at the gate. */
export async function placeSquads(pool: Pool, playerId: string, places: Places): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const { holdings } = await standing(client, row);
    await saveArmy(client, playerId, row.army, { slots: regroup(holdings, places) });
  });
  return getArmy(pool, playerId);
}

/** A squad goes its own way, for good. It must be the one the player saw. */
export async function releaseSquad(
  pool: Pool,
  playerId: string,
  { holder, ...squad }: SlotSquad & { holder: string },
): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const { holdings, gate } = await standing(client, row);
    const list = holder === GATE ? gate : (holdings[holder]?.here ?? []);
    const at = list.findIndex((s) => s.troop === squad.troop && s.count === squad.count && s.band === squad.band);
    if (at < 0) throw new ArmyError("not_there", "Цей загін уже не тут. Подивись, як усі стоять тепер.");
    list.splice(at, 1);
    const named = squad.band === undefined ? {} : await breakUp(client, playerId, squad.band);
    const nameless = squad.count - (named[squad.troop] ?? 0);
    const army = takeFromArmy(row.army, { [squad.troop]: nameless });
    if (!army) throw new ArmyError("not_there", "Цей загін уже не тут. Подивись, як усі стоять тепер.");
    await saveArmy(client, playerId, army, { slots: holdings });
  });
  return getArmy(pool, playerId);
}

async function readDwellings(db: Pool | PoolClient, playerId: string): Promise<Map<string, DwellingState>> {
  const { rows } = await db.query<{ dwelling: string; level: number; since: Record<string, number> }>(
    "SELECT dwelling, level, since FROM army_dwellings WHERE player_id = $1",
    [playerId],
  );
  return new Map(rows.map((r) => [r.dwelling, { level: r.level, since: r.since }]));
}

/** Fighters the forge has added to a building after it was built start gathering when they are first seen. */
const known = (d: TroopDwelling, state: DwellingState, now: number): DwellingState => ({
  level: state.level,
  since: Object.fromEntries(d.fighters.map((f) => [f.troop, state.since[f.troop] ?? now])),
});

function dwellingView(
  d: TroopDwelling,
  row: ArmyRow,
  built: ReadonlyMap<string, DwellingState>,
  now: number,
): DwellingView {
  const state = built.get(d.id);
  const level = state?.level ?? 0;
  return {
    id: d.id,
    level,
    open: !d.needsCard || row.cards.includes(d.id),
    cost: dwellingCost(d, level, built.size === 0),
    stock: dwellingStock(d, state ? known(d, state, now) : { level: 1, since: {} }, now),
  };
}

async function fightersAway(db: Pool | PoolClient, playerId: string): Promise<Army> {
  const { rows } = await db.query<{ sent: Army }>(
    "SELECT sent FROM field_battles WHERE player_id = $1 AND status = 'active'",
    [playerId],
  );
  return rows.reduce<Army>((all, r) => addToArmy(all, r.sent), {});
}

/** Of the days that things are counted by. */
export const dayNumber = (now: number): number => Math.floor(now / (24 * 3_600_000));
/** Practice battles that have paid today; friendly ones are practice too. */
export const drillsPaid = (row: Pick<ArmyRow, "drill_day" | "drill_count">, now: number): number =>
  row.drill_day === dayNumber(now) ? row.drill_count : 0;

/** One more of them has paid. The army of the player must be locked. */
export async function countDrill(client: PoolClient, row: ArmyRow, now: number): Promise<void> {
  await client.query("UPDATE army_players SET drill_day = $2, drill_count = $3 WHERE player_id = $1", [
    row.player_id,
    dayNumber(now),
    drillsPaid(row, now) + 1,
  ]);
}

/**
 * Battles the player has fought to the end with fighters of their own. Those where nobody falls do not count: there
 * is nothing to forgive.
 */
export async function battlesFought(db: Pool | PoolClient, playerId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM field_battles
     WHERE player_id = $1 AND army = 'own' AND kind NOT IN ('duel', 'guard') AND status = 'finished'`,
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

/** The player's fighters and buildings as of `now`. Nothing is written: what has gathered is computed. */
export async function getArmy(pool: Pool, playerId: string, now = gameNow()): Promise<ArmyView> {
  const { campaign } = loadFieldContent();
  const row = await findArmy(pool, playerId, false);
  const at = new Date(now).toISOString();
  if (!row) {
    return {
      now: at,
      nation: null,
      canChange: true,
      army: {},
      away: {},
      dwellings: [],
      leaders: [],
      bands: [],
      holders: [],
      gate: [],
      barracks: 0,
      fallen: [],
      bestiary: {},
      next: nextBattle(campaign, 0),
    };
  }
  const [{ dwellings }, built, sent, leaders, { bands, fallen }, fought, rescued, { holdings, gate, muster }] =
    await Promise.all([
      gameSources(pool),
      readDwellings(pool, playerId),
      fightersAway(pool, playerId),
      listLeaders(pool, playerId, now),
      listBands(pool, playerId),
      battlesFought(pool, playerId),
      rescuedAt(pool, playerId, now),
      standing(pool, row, now),
    ]);
  // Those who are away in a band are shown with it.
  const inBands = bands.reduce<Army>((all, b) => (b.battleId ? addToArmy(all, { [b.troop]: b.count }) : all), {});
  const away = Object.fromEntries(
    Object.entries(sent).flatMap(([troop, n]) => {
      const nameless = n - (inBands[troop] ?? 0);
      return nameless > 0 ? [[troop, nameless]] : [];
    }),
  );
  return {
    now: at,
    nation: row.nation,
    canChange: built.size === 0 && untouched(row) && (await castleFree(pool, playerId)),
    army: row.army,
    away,
    dwellings: dwellings.filter((d) => d.nation === row.nation).map((d) => dwellingView(d, row, built, now)),
    leaders,
    bands,
    holders: Object.entries(muster.most).map(([id, most]) => ({
      id,
      most,
      here: holdings[id]?.here ?? [],
      away: holdings[id]?.away?.squads ?? [],
    })),
    gate,
    barracks: muster.barracks,
    fallen,
    bestiary: row.bestiary,
    next: nextBattle(campaign, fought, rescued),
  };
}

/** A band is broken up at the player's wish: its fighters stay, its name does not. */
export async function breakUpBand(pool: Pool, playerId: string, id: string): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const { army } = await lockArmy(client, playerId);
    await saveArmy(client, playerId, addToArmy(army, await breakUp(client, playerId, id)));
  });
  return getArmy(pool, playerId);
}

const starterOf = (nation: PlayerNation): Army => loadFieldContent().campaign.starter[nation] ?? {};

/** The starting army as it came: nobody has fallen, joined or gone to a battle. */
function untouched({ army, nation }: ArmyRow): boolean {
  const starter = starterOf(nation);
  const all = new Set([...Object.keys(starter), ...Object.keys(army)]);
  return [...all].every((troop) => (army[troop] ?? 0) === (starter[troop] ?? 0));
}

/** The castle has nothing in it that only one nation can have. */
async function castleFree(db: Pool | PoolClient, playerId: string): Promise<boolean> {
  const own = loadContent()
    .buildings.filter((b) => b.faction)
    .map((b) => b.id);
  const { rowCount } = await db.query(
    `SELECT 1 FROM castles c JOIN castle_buildings b ON b.castle_id = c.id
     WHERE c.owner_id = $1 AND b.building = ANY($2::text[])
     UNION ALL
     SELECT 1 FROM castles c JOIN castle_construction q ON q.castle_id = c.id
     WHERE c.owner_id = $1 AND q.building = ANY($2::text[]) LIMIT 1`,
    [playerId, own],
  );
  return (rowCount ?? 0) === 0;
}

/**
 * The first choice brings the starting army. A change of mind swaps it for the other one, as long as the army
 * has not fought yet and nothing is built.
 */
export async function chooseNation(pool: Pool, playerId: string, nation: PlayerNation): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const starter = JSON.stringify(starterOf(nation));
    const made = await client.query(
      "INSERT INTO army_players (player_id, nation, army) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [playerId, nation, starter],
    );
    // Whoever fought the first battle before there was an army has met its beasts all the same.
    if (made.rowCount === 1) return noteFirstFoes(client, playerId);
    const row = await lockArmy(client, playerId);
    if (row.nation === nation) return;
    if ((await readDwellings(client, playerId)).size > 0 || !(await castleFree(client, playerId))) {
      throw new ArmyError("nation_settled", "Твій замок уже має будівлі: сторону не змінити.");
    }
    if (!untouched(row)) {
      throw new ArmyError("nation_settled", "Твоє військо вже має свою історію: сторону не змінити.");
    }
    await client.query("UPDATE army_players SET nation = $2, army = $3 WHERE player_id = $1", [
      playerId,
      nation,
      starter,
    ]);
    await client.query("UPDATE castles SET faction = $2 WHERE owner_id = $1", [
      playerId,
      loadCastleRules().nations[nation],
    ]);
  });
  return getArmy(pool, playerId);
}

async function ownDwelling(client: PoolClient, row: ArmyRow, id: string): Promise<TroopDwelling> {
  const found = (await gameSources(client)).dwellings.find((d) => d.id === id && d.nation === row.nation);
  if (!found) throw new ArmyError("unknown_dwelling", "Твоя сторона такої будівлі не має.");
  return found;
}

/**
 * Builds a building or raises it by one level. `toLevel` is what the player saw on the button: a second tap
 * on the same button changes nothing and costs nothing.
 */
export async function raiseOwnDwelling(
  pool: Pool,
  playerId: string,
  id: string,
  toLevel: number,
  now = gameNow(),
): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const dwelling = await ownDwelling(client, row, id);
    if (dwelling.needsCard && !row.cards.includes(id)) {
      throw new ArmyError("needs_card", "Для цієї будівлі потрібне креслення. Його знаходять у битвах.");
    }
    const built = await readDwellings(client, playerId);
    const state = built.get(id);
    const level = state?.level ?? 0;
    if (toLevel <= level) return;
    const cost = dwellingCost(dwelling, level, built.size === 0);
    if (!cost || toLevel !== level + 1) throw new ArmyError("max_level", "Вище вже не збудувати.");
    const debit = Object.fromEntries(
      Object.entries(cost).flatMap(([resource, n]) => (n && n > 0 ? [[resource, -n]] : [])),
    ) as WalletChanges;
    if (Object.keys(debit).length > 0) {
      try {
        await changeWalletInTransaction(client, playerId, debit, {
          reason: "building",
          ref: `dwelling:${id}:${toLevel}`,
          idempotencyKey: `dwelling:${id}:${toLevel}`,
        });
      } catch (error) {
        if (error instanceof InsufficientResourcesError) {
          throw new ArmyError("insufficient_resources", "Не вистачає ресурсів.", { missing: error.missing });
        }
        throw error;
      }
    }
    const next = state ? raiseDwelling(dwelling, known(dwelling, state, now), now) : newDwelling(dwelling, now);
    await writeDwelling(client, playerId, id, next);
  });
  return getArmy(pool, playerId, now);
}

async function writeDwelling(client: PoolClient, playerId: string, id: string, state: DwellingState): Promise<void> {
  await client.query(
    `INSERT INTO army_dwellings (player_id, dwelling, level, since) VALUES ($1, $2, $3, $4)
     ON CONFLICT (player_id, dwelling) DO UPDATE SET level = EXCLUDED.level, since = EXCLUDED.since`,
    [playerId, id, state.level, JSON.stringify(state.since)],
  );
}

/** Everybody who has gathered in a building goes to the player's army. */
export async function takeFighters(
  pool: Pool,
  playerId: string,
  id: string,
  now = gameNow(),
): Promise<{ taken: Army; army: ArmyView }> {
  const taken = await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const dwelling = await ownDwelling(client, row, id);
    const state = (await readDwellings(client, playerId)).get(id);
    if (!state) throw new ArmyError("not_built", "Спершу збудуй цю будівлю.");
    const { holdings, muster } = await standing(client, row, now);
    let here = { slots: holdings, army: row.army };
    let refused = false;
    const result = takeFromDwelling(dwelling, known(dwelling, state, now), now, (troop, ready) => {
      const count = Math.min(ready, roomFor(here.slots, troop, muster));
      if (count === 0) refused = true;
      const army = addToArmy(here.army, { [troop]: count });
      here = { army, slots: settle(here.slots, { ...muster, army }).holdings };
      return count;
    });
    if (refused && Object.keys(result.taken).length === 0) {
      throw new ArmyError("no_room", "Немає вільного місця: у «Війську» переклади загони або відпусти когось.");
    }
    await writeDwelling(client, playerId, id, result.state);
    if (Object.keys(result.taken).length > 0) await saveArmy(client, playerId, addToArmy(row.army, result.taken));
    return result.taken;
  });
  return { taken, army: await getArmy(pool, playerId, now) };
}

/** Where the player is now, if they have said so recently enough. */
async function freshCell(pool: Pool, playerId: string): Promise<CellId | null> {
  const here = await getPlayerCell(pool, playerId);
  if (!here) return null;
  const minutes = (Date.now() - here.updatedAt.getTime()) / 60_000;
  return minutes <= loadFieldContent().campaign.wild.maxLocationAgeMinutes ? here.cell : null;
}

/** The band of a cell and the spot where it waits: never at a cemetery, a memorial or a military object. */
async function bandIn(
  pool: Pool,
  cell: CellId,
  now: number,
): Promise<(WildBand & { at: LatLng; name: string }) | null> {
  const [{ terrain }, { wilds, troops }] = await Promise.all([getCellTerrain(pool, cell), gameSources(pool)]);
  const band = wildBandAt(cell, terrain as Terrain, now, wilds, loadFieldContent().campaign.wild);
  if (!band) return null;
  const { points } = await placeInCell(pool, cell, { count: 1, seed: seedFromString(`wild:${cell}:${band.until}`) });
  return points[0] ? { ...band, at: points[0], name: troops[band.troop]?.name ?? band.troop } : null;
}

const wildTurn = (now: number): number => Math.floor(now / (loadFieldContent().campaign.wild.periodHours * 3_600_000));

/** Everybody the player could call in this period has come already. */
const metEnough = (row: ArmyRow | null, now: number): boolean =>
  row !== null && row.wild_turn === wildTurn(now) && row.wild_count >= loadFieldContent().campaign.wild.perPeriod;

/** When the next band can be called. A walk is as good as a rest: some cells away from the last call nobody waits. */
function restEnds(row: ArmyRow | null, here: CellId | null): number {
  if (!row?.wild_at) return 0;
  const { restMinutes, restSteps } = loadFieldContent().campaign.wild;
  if (here && row.wild_cell && cellSteps(here, row.wild_cell) >= restSteps) return 0;
  return row.wild_at.getTime() + restMinutes * 60_000;
}

/** The band the player has already called in this period is gone for them. */
const alreadyMet = (row: ArmyRow | null, band: WildBand): boolean =>
  row?.wild_cell === band.cell &&
  (row.wild_at?.getTime() ?? 0) >= band.until - loadFieldContent().campaign.wild.periodHours * 3_600_000;

/** Whoever goes alone comes once: a player who has them, at home or in a battle, does not meet a second one. */
const haveAlready = (troop: string, ...armies: Array<Army | undefined>): boolean =>
  loadFieldContent().troops[troop]?.lone === true && armies.some((a) => (a?.[troop] ?? 0) > 0);

/** Fighters who wait on the map around the player. */
export async function wildAround(pool: Pool, playerId: string, now = gameNow()): Promise<WildView> {
  const { wild } = loadFieldContent().campaign;
  const [here, row, away] = await Promise.all([
    freshCell(pool, playerId),
    findArmy(pool, playerId, false),
    fightersAway(pool, playerId),
  ]);
  const turnEnds = (wildTurn(now) + 1) * wild.periodHours * 3_600_000;
  const enough = metEnough(row, now);
  const rest = enough ? turnEnds : restEnds(row, here);
  const restWalk = walkMeters(wild.restSteps);
  const view = { restUntil: rest > now ? new Date(rest).toISOString() : null, restWalk, enough };
  if (!here) return { ...view, bands: null };
  const found = await Promise.all(
    nearbyCells(here, wild.showSteps).map(async (cell) => {
      const band = await bandIn(pool, cell, now);
      if (!band || alreadyMet(row, band) || haveAlready(band.troop, row?.army, away)) return [];
      return [
        {
          cell,
          at: band.at,
          troop: band.troop,
          name: band.name,
          count: band.count,
          until: new Date(band.until).toISOString(),
          steps: cellSteps(here, cell),
        },
      ];
    }),
  );
  return { ...view, bands: found.flat().sort((a, b) => a.steps - b.steps) };
}

/** Calls the band of a cell to the player's army. The player must be within reach of it now. */
export async function meetWild(
  pool: Pool,
  playerId: string,
  cell: CellId,
  now = gameNow(),
): Promise<{ taken: Army; army: ArmyView }> {
  const here = await freshCell(pool, playerId);
  if (!here)
    throw new ArmyError("location_required", "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  if (!nearbyCells(here, loadReach().cellSteps).includes(cell)) {
    throw new ArmyError("too_far", "Підійди ближче до них.");
  }
  const band = await bandIn(pool, cell, now);
  const taken = await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    if (!band || alreadyMet(row, band)) throw new ArmyError("nobody_here", "Тут уже нікого немає.");
    if (haveAlready(band.troop, row.army, await fightersAway(client, playerId)))
      throw new ArmyError("nobody_here", `${band.name} вже з тобою, другого такого немає.`);
    const rest = restEnds(row, here);
    if (rest > now) {
      const walk = walkMeters(loadFieldContent().campaign.wild.restSteps);
      throw new ArmyError("rest", `Нові люди ще звикають до твоїх. Зачекай або пройди метрів ${walk}.`, {
        until: new Date(rest).toISOString(),
      });
    }
    if (metEnough(row, now)) {
      throw new ArmyError("rest", "На сьогодні досить: годувати ще більше людей нема чим.", {
        until: new Date(band.until).toISOString(),
      });
    }
    const { holdings, muster } = await standing(client, row, now);
    if (roomFor(holdings, band.troop, muster) < band.count) {
      throw new ArmyError("no_room", `${band.name}: для них немає місця. У «Війську» звільни його, вони зачекають.`);
    }
    const joined = { [band.troop]: band.count };
    const met = row.wild_turn === wildTurn(now) ? row.wild_count : 0;
    await saveArmy(client, playerId, addToArmy(row.army, joined));
    await client.query(
      `UPDATE army_players SET wild_cell = $2, wild_at = $3, wild_turn = $4, wild_count = $5, bestiary = $6
       WHERE player_id = $1`,
      [playerId, cell, new Date(now), wildTurn(now), met + 1, JSON.stringify(seenBeast(row.bestiary, band.troop))],
    );
    return joined;
  });
  return { taken, army: await getArmy(pool, playerId, now) };
}
