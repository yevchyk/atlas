import {
  type CastlePreview,
  castleGround,
  type FieldGrid,
  type FortPlan,
  type FortProblem,
  type FortView,
  fortProblem,
  fortWorth,
  militiaOf,
  type OwnSquads,
  prepareField,
  readyFort,
  redrawFort,
  repairPrice,
  type StrategyId,
  type Stronghold,
  scenarioMap,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  type FieldMap,
  type FortPiece,
  type PlayerNation,
  troopWorth,
  type WalletChanges,
} from "@atlas/shared";
import { gameSources } from "../army/forge";
import { castleLevels, isBesieged } from "../battles/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "../economy/wallet";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { type FieldPlace, fieldAt } from "./place";
import type { TileSource } from "./tiles";

export interface CastleRow {
  id: string;
  owner_id: string;
  owner_name: string;
  lat: number;
  lng: number;
}

interface FortRow {
  castle_id: string;
  place_id: string;
  pieces: FortPiece[];
  garrison: OwnSquads;
  doctrine: StrategyId;
}

/** A castle on its field and the fort its owner has drawn. */
export interface Hold {
  row: CastleRow;
  place: FieldPlace;
  castle: { x: number; y: number; size: number };
  zones: FieldMap["zones"];
  grid: FieldGrid;
  townHall: number;
  fort: Pick<FortRow, "pieces" | "garrison" | "doctrine">;
}

export async function findCastle(
  db: Pool | PoolClient,
  by: "id" | "owner_id",
  value: string,
): Promise<CastleRow | null> {
  const { rows } = await db.query<CastleRow>(
    `SELECT c.id, c.owner_id, p.name AS owner_name, ST_Y(c.public_location) AS lat, ST_X(c.public_location) AS lng
     FROM castles c JOIN players p ON p.id = c.owner_id WHERE c.${by} = $1`,
    [value],
  );
  return rows[0] ?? null;
}

/** The field around a castle's public point, never around its owner's address. A castle that moves gets a new one. */
async function castlePlace(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  log?: (msg: string) => void,
): Promise<FieldPlace> {
  const rules = loadFieldContent().fort;
  const place = await fieldAt(
    pool,
    tiles,
    {
      key: `castle:${castle.id}:${castle.lat.toFixed(5)}:${castle.lng.toFixed(5)}`,
      name: `Замок · ${castle.owner_name}`,
      lat: castle.lat,
      lng: castle.lng,
      zones: (map, spot) => castleGround(map, spot, rules)?.zones ?? null,
    },
    log,
  );
  if (!place) throw new FieldError("no_ground", "Мапа довкола замку зараз недоступна. Спробуй трохи згодом.");
  return place;
}

const minus = (price: WalletChanges): WalletChanges =>
  Object.fromEntries(Object.entries(price).map(([r, n]) => [r, -(n ?? 0)]));

async function pay(client: PoolClient, playerId: string, changes: WalletChanges, reason: "building" | "repair") {
  if (!Object.values(changes).some((n) => n !== 0)) return;
  try {
    await changeWalletInTransaction(client, playerId, changes, { reason, ref: "fort" });
  } catch (error) {
    if (error instanceof InsufficientResourcesError) {
      throw new FieldError("insufficient_resources", "Не вистачає ресурсів на укріплення.");
    }
    throw error;
  }
}

/** Locks a castle's fort until the end of the transaction. One that stands at an old place is paid back whole. */
async function lockFort(client: PoolClient, castle: CastleRow, placeId: string): Promise<FortRow> {
  await client.query(
    "INSERT INTO castle_forts (castle_id, place_id) VALUES ($1, $2) ON CONFLICT (castle_id) DO NOTHING",
    [castle.id, placeId],
  );
  const { rows } = await client.query<FortRow>("SELECT * FROM castle_forts WHERE castle_id = $1 FOR UPDATE", [
    castle.id,
  ]);
  const row = rows[0] as FortRow;
  if (row.place_id === placeId) return row;
  await pay(client, castle.owner_id, fortWorth(row.pieces, loadFieldContent().fort), "building");
  await client.query("UPDATE castle_forts SET place_id = $2, pieces = '[]' WHERE castle_id = $1", [castle.id, placeId]);
  return { ...row, place_id: placeId, pieces: [] };
}

/** Everything about a castle on its field. */
export async function holdOf(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  log?: (msg: string) => void,
): Promise<Hold> {
  const rules = loadFieldContent().fort;
  const place = await castlePlace(pool, tiles, castle, log);
  const ground = castleGround(place.map, place.spot, rules);
  if (!ground) throw new FieldError("no_ground", "Довкола замку немає місця для фортеці.");
  const fort = await withTransaction(pool, (client) => lockFort(client, castle, place.id));
  return {
    row: castle,
    place,
    ...ground,
    grid: prepareField(scenarioMap(place.map, ground)),
    townHall: (await castleLevels(pool, castle.id, gameNow()))["town-hall"] ?? 1,
    fort,
  };
}

/** An owner who has not chosen a nation yet is defended by the folk of the Volnytsia. */
export async function nationOf(db: Pool | PoolClient, playerId: string): Promise<PlayerNation> {
  const { rows } = await db.query<{ nation: PlayerNation }>("SELECT nation FROM army_players WHERE player_id = $1", [
    playerId,
  ]);
  return rows[0]?.nation ?? "volnytsia";
}

/** Squads of the garrison who are really at home, and how many fighters that takes. */
export function presentGarrison(garrison: OwnSquads, home: Army): { squads: OwnSquads; sent: Army } {
  const left = { ...home };
  const squads: OwnSquads = [];
  let sent: Army = {};
  for (const { troop, count } of garrison) {
    const n = Math.min(count, left[troop] ?? 0);
    if (n <= 0) continue;
    left[troop] = (left[troop] ?? 0) - n;
    squads.push({ troop, count: n });
    sent = addToArmy(sent, { [troop]: n });
  }
  return { squads, sent };
}

/** The castle as the engine's scenarios want it. */
export async function strongholdOf(
  db: Pool | PoolClient,
  { row, place, castle, zones, townHall }: Hold,
  { pieces, garrison, doctrine }: Hold["fort"],
): Promise<Stronghold> {
  const nation = await nationOf(db, row.owner_id);
  const militia = militiaOf(nation, townHall, loadFieldContent().fort, (await gameSources(db)).troops);
  return { mapId: place.map.id, owner: row.owner_name, nation, castle, zones, pieces, garrison, militia, doctrine };
}

// ---------------------------------------------------------------------------------------------------
// The owner's side

async function ownCastle(db: Pool | PoolClient, playerId: string): Promise<CastleRow> {
  const castle = await findCastle(db, "owner_id", playerId);
  if (!castle) throw new FieldError("no_castle", "Спершу постав замок на мапі.");
  return castle;
}

async function ownHold(pool: Pool, tiles: TileSource, playerId: string, log?: (msg: string) => void) {
  return holdOf(pool, tiles, await ownCastle(pool, playerId), log);
}

export async function getFort(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  log?: (msg: string) => void,
): Promise<FortView> {
  const hold = await ownHold(pool, tiles, playerId, log);
  const { fort: rules } = loadFieldContent();
  const { place, castle, zones, grid, townHall, fort } = hold;
  const nation = await nationOf(pool, playerId);
  return {
    castleId: hold.row.id,
    owner: hold.row.owner_name,
    nation,
    map: { ...place.map, zones },
    castle,
    townHall,
    pieces: fort.pieces,
    ready: readyFort(grid, castle, zones.attacker, rules, townHall),
    garrison: fort.garrison,
    militia: militiaOf(nation, townHall, rules, (await gameSources(pool)).troops),
    doctrine: fort.doctrine,
    besieged: await isBesieged(pool, hold.row.id),
  };
}

const problems: Record<FortProblem, string> = {
  outside: "Укріплення виходить за межі двору.",
  keep: "Тут стоїть сама твердиня.",
  taken: "Два укріплення на одному місці.",
  water: "На воді не збудуєш.",
  house: "Тут уже стоїть будинок, він і є стіною.",
  "too-many": "Забагато укріплень для такої ратуші.",
  shape: "Такого укріплення не буває.",
};

/** Changes the fort inside a transaction that nobody can besiege meanwhile. */
async function changeFort(
  pool: Pool,
  hold: Hold,
  change: (client: PoolClient, fort: FortRow) => Promise<Pick<FortRow, "pieces" | "garrison" | "doctrine">>,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`siege:${hold.row.id}`]);
    if (await isBesieged(client, hold.row.id)) {
      throw new FieldError("besieged", "Замок в облозі: будівничі ховаються в льоху.");
    }
    const next = await change(client, await lockFort(client, hold.row, hold.place.id));
    await client.query(
      "UPDATE castle_forts SET pieces = $2, garrison = $3, doctrine = $4, updated_at = now() WHERE castle_id = $1",
      [hold.row.id, JSON.stringify(next.pieces), JSON.stringify(next.garrison), next.doctrine],
    );
  });
}

export async function saveFort(pool: Pool, tiles: TileSource, playerId: string, plan: FortPlan): Promise<FortView> {
  const { fort: rules } = loadFieldContent();
  const hold = await ownHold(pool, tiles, playerId);
  const wrong = fortProblem(hold.grid, plan.pieces, hold.castle, rules, hold.townHall);
  if (wrong) throw new FieldError("bad_fort", problems[wrong.problem]);
  const { troops } = await gameSources(pool);
  if (plan.garrison.length > rules.garrison.most) {
    throw new FieldError("bad_squad", `У замку не більше ${rules.garrison.most} загонів.`);
  }
  for (const { troop, count } of plan.garrison) {
    if (count > (troops[troop]?.count ?? 0)) throw new FieldError("bad_squad", "Такого загону не буває.");
  }
  await changeFort(pool, hold, async (client, fort) => {
    const { pieces, pay: bill } = redrawFort(fort.pieces, plan.pieces, rules);
    await pay(client, playerId, bill, "building");
    return { pieces, garrison: plan.garrison, doctrine: plan.doctrine };
  });
  return getFort(pool, tiles, playerId);
}

/** Mends everything a siege has broken. */
export async function repairFort(pool: Pool, tiles: TileSource, playerId: string): Promise<FortView> {
  const hold = await ownHold(pool, tiles, playerId);
  await changeFort(pool, hold, async (client, fort) => {
    await pay(client, playerId, minus(repairPrice(fort.pieces, loadFieldContent().fort)), "repair");
    return { ...fort, pieces: fort.pieces.map(({ broken: _, ...p }) => p) };
  });
  return getFort(pool, tiles, playerId);
}

/** After a siege: what fell stays broken. The walls of the battle come in the order of the pieces that stood. */
export async function breakFort(client: PoolClient, castleId: string, standing: readonly boolean[]): Promise<void> {
  const { rows } = await client.query<Pick<FortRow, "pieces">>(
    "SELECT pieces FROM castle_forts WHERE castle_id = $1 FOR UPDATE",
    [castleId],
  );
  if (!rows[0]) return;
  let i = 0;
  const pieces = rows[0].pieces.map((p) => (p.broken || standing[i++] !== false ? p : { ...p, broken: true as const }));
  await client.query("UPDATE castle_forts SET pieces = $2 WHERE castle_id = $1", [castleId, JSON.stringify(pieces)]);
}

// ---------------------------------------------------------------------------------------------------
// A scout's look

export async function scout(pool: Pool, hold: Hold): Promise<Omit<CastlePreview, "cost" | "problem">> {
  const { fort: rules } = loadFieldContent();
  const { troops } = await gameSources(pool);
  const standing = hold.fort.pieces.filter((p) => !p.broken);
  const count = (...kinds: Array<FortPiece["kind"]>) => standing.filter((p) => kinds.includes(p.kind)).length;
  const nation = await nationOf(pool, hold.row.owner_id);
  const squads = [...hold.fort.garrison, ...militiaOf(nation, hold.townHall, rules, troops)];
  const worth = squads.reduce((sum, { troop, count: n }) => {
    const kind = troops[troop];
    return kind ? sum + troopWorth(kind, n) : sum;
  }, 0);
  return {
    id: hold.row.id,
    owner: hold.row.owner_name,
    format: rules.siege.format,
    walls: count("fence", "gate"),
    towers: count("archer-tower", "cannon"),
    worth: Math.round(worth / 100) * 100,
  };
}
