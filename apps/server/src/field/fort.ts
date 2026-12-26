import {
  type CastleGround,
  type CastlePreview,
  castleGround,
  type FieldGrid,
  type FortPlan,
  type FortView,
  fortProblem,
  fortProblemWords,
  fortWorth,
  militiaOf,
  type OwnSquads,
  pieceOnField,
  prepareField,
  readyFort,
  redrawFort,
  repairPrice,
  type SidePreview,
  type StrategyId,
  type Stronghold,
  scenarioMap,
  shutByWater,
  sideOfPiece,
  walkersFrom,
  type YardOnMap,
} from "@atlas/battle/field";
import {
  type CastleSide,
  castleSides,
  type FortPiece,
  isWall,
  type LngLat,
  type PlayerNation,
  troopWorth,
  type WalletChanges,
} from "@atlas/shared";
import { bandsAtHome } from "../army/bands";
import { gameSources } from "../army/forge";
import { castleLevels, isBesieged } from "../battles/service";
import { yardMetres } from "../castle/yard";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "../economy/wallet";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { type FieldPlace, fieldAt, type Geo, geoOf, offField } from "./place";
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
  keep: Geo | null;
}

/** A castle on its field, the ways to it and the fort its owner has drawn. */
export interface Hold extends CastleGround {
  row: CastleRow;
  place: FieldPlace;
  grid: FieldGrid;
  townHall: number;
  /** Level of the building that gives the yard. */
  masonry: number;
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
export async function castlePlace(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  log?: (msg: string) => void,
): Promise<FieldPlace> {
  const place = await fieldAt(pool, tiles, askedFor(castle), log);
  if (!place) throw new FieldError("no_ground", "Мапа довкола замку зараз недоступна. Спробуй трохи згодом.");
  return place;
}

const askedFor = (castle: CastleRow) => ({
  key: `castle:${castle.id}:${castle.lat.toFixed(5)}:${castle.lng.toFixed(5)}`,
  name: `Замок · ${castle.owner_name}`,
  lat: castle.lat,
  lng: castle.lng,
  beside: loadFieldContent().fort.beside,
  zones: (map: Parameters<typeof castleGround>[0], spot: FieldPlace["spot"]) =>
    castleGround(map, spot, loadFieldContent().fort)?.zones ?? null,
});

/** A field never changes, and neither do the ways to the castle on it: to find them takes a tenth of a second. */
const grounds = new Map<string, CastleGround | null>();
const KNOWN_GROUNDS = 500;
function groundOf(place: FieldPlace): CastleGround | null {
  const known = grounds.get(place.id);
  if (known !== undefined) return known;
  const ground = castleGround(place.map, place.spot, loadFieldContent().fort);
  if (grounds.size >= KNOWN_GROUNDS) grounds.clear();
  grounds.set(place.id, ground);
  return ground;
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
  await client.query("UPDATE castle_forts SET place_id = $2, pieces = '[]', keep = NULL WHERE castle_id = $1", [
    castle.id,
    placeId,
  ]);
  return { ...row, place_id: placeId, pieces: [] };
}

/** Everything about a castle on its field. */
export async function holdOf(
  pool: Pool,
  tiles: TileSource,
  castle: CastleRow,
  log?: (msg: string) => void,
): Promise<Hold> {
  const place = await castlePlace(pool, tiles, castle, log);
  const ground = groundOf(place);
  if (!ground) throw new FieldError("no_ground", "Довкола замку немає місця для фортеці.");
  const fort = await withTransaction(pool, (client) => lockFort(client, castle, place.id));
  if (!fort.keep) await markKeep(pool, tiles, castle, place, ground);
  const levels = await castleLevels(pool, castle.id, gameNow());
  return {
    row: castle,
    place,
    ...ground,
    grid: prepareField(scenarioMap(place.map, ground)),
    townHall: levels["town-hall"] ?? 1,
    masonry: levels[loadFieldContent().fort.building] ?? 1,
    fort,
  };
}

/** Writes down where the keep stands on the earth: the border of the yard on the map goes around it. */
async function markKeep(pool: Pool, tiles: TileSource, castle: CastleRow, place: FieldPlace, ground: CastleGround) {
  const geo = await geoOf(pool, tiles, askedFor(castle), place);
  if (!geo) return;
  const keep: Geo = { ...offField(ground.castle, geo, place.map.size), turn: geo.turn };
  await pool.query("UPDATE castle_forts SET keep = $3 WHERE castle_id = $1 AND place_id = $2", [
    castle.id,
    place.id,
    JSON.stringify(keep),
  ]);
}

/** An owner who has not chosen a nation yet is defended by the folk of the Volnytsia. */
export async function nationOf(db: Pool | PoolClient, playerId: string): Promise<PlayerNation> {
  const { rows } = await db.query<{ nation: PlayerNation }>("SELECT nation FROM army_players WHERE player_id = $1", [
    playerId,
  ]);
  return rows[0]?.nation ?? "volnytsia";
}

/** The castle as the engine's scenarios want it, with the enemy at one of its sides. */
export async function strongholdOf(
  db: Pool | PoolClient,
  { row, place, castle, zones, fronts, ways, side, townHall }: Hold,
  { pieces, garrison, doctrine }: Hold["fort"],
  from: CastleSide = side,
): Promise<Stronghold> {
  const nation = await nationOf(db, row.owner_id);
  const { troops } = await gameSources(db);
  const militia = militiaOf(nation, townHall, loadFieldContent().fort, troops, shutByWater(ways, from));
  const plan = { pieces, garrison, militia, doctrine, zones: fronts[from] ?? zones };
  return { mapId: place.map.id, owner: row.owner_name, nation, castle, townHall, ...plan };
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
  const { place, castle, side, ways, fronts, zones, grid, townHall, masonry, fort } = hold;
  const nation = await nationOf(pool, playerId);
  return {
    castleId: hold.row.id,
    owner: hold.row.owner_name,
    nation,
    map: { ...place.map, zones },
    castle,
    side,
    ways,
    fronts,
    townHall,
    masonry,
    pieces: fort.pieces,
    ready: readyFort(grid, castle, walkersFrom(hold), rules, masonry),
    garrison: fort.garrison,
    bands: await bandsAtHome(pool, playerId),
    militia: militiaOf(nation, townHall, rules, (await gameSources(pool)).troops, shutByWater(ways, side)),
    doctrine: fort.doctrine,
    besieged: await isBesieged(pool, hold.row.id),
  };
}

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
  const wrong = fortProblem(hold.grid, plan.pieces, hold.castle, rules, hold.masonry);
  if (wrong) throw new FieldError("bad_fort", fortProblemWords[wrong.problem]);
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
// The yard on the map of the city

/** The own fort as lines and points of the map; null while the place of the field on the earth is not known. */
export async function yardOnMap(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  log?: (msg: string) => void,
): Promise<YardOnMap | null> {
  const hold = await ownHold(pool, tiles, playerId, log);
  const geo = await geoOf(pool, tiles, askedFor(hold.row), hold.place);
  if (!geo) return null;
  const { fort: rules } = loadFieldContent();
  const at = (p: { x: number; y: number }): LngLat => {
    const { lat, lng } = offField(p, geo, hold.place.map.size);
    return [lng, lat];
  };
  const placed = hold.fort.pieces.map((p) => ({ kind: p.kind, on: pieceOnField(p, hold.castle, rules) }));
  return {
    lines: placed.flatMap(({ kind, on }) => (isWall(kind) && on.b ? [{ kind, line: [at(on.a), at(on.b)] }] : [])),
    points: placed.flatMap(({ kind, on }) => (isWall(kind) ? [] : [{ kind, at: at(on.a) }])),
  };
}

// ---------------------------------------------------------------------------------------------------
// A scout's look

export async function scout(pool: Pool, hold: Hold): Promise<Omit<CastlePreview, "cost" | "problem">> {
  const { fort: rules } = loadFieldContent();
  const { troops } = await gameSources(pool);
  const standing = hold.fort.pieces.filter((p) => !p.broken);
  const nation = await nationOf(pool, hold.row.owner_id);
  const count = (pieces: readonly FortPiece[], ...kinds: Array<FortPiece["kind"]>) =>
    pieces.filter((p) => kinds.includes(p.kind)).length;
  const worthFrom = (from: CastleSide) => {
    const militia = militiaOf(nation, hold.townHall, rules, troops, shutByWater(hold.ways, from));
    const worth = [...hold.fort.garrison, ...militia].reduce((sum, { troop, count: n }) => {
      const kind = troops[troop];
      return kind ? sum + troopWorth(kind, n) : sum;
    }, 0);
    return Math.round(worth / 100) * 100;
  };
  const sides = castleSides.map((side): SidePreview => {
    const here = standing.filter((p) => sideOfPiece(p, rules) === side);
    return {
      side,
      way: hold.ways[side],
      walls: count(here, "fence"),
      gates: count(here, "gate"),
      moats: count(here, "moat"),
      towers: count(here, "archer-tower", "cannon"),
      worth: worthFrom(side),
    };
  });
  return {
    id: hold.row.id,
    owner: hold.row.owner_name,
    format: rules.siege.format,
    yard: yardMetres(hold.masonry),
    side: hold.side,
    sides,
    walls: count(standing, "fence", "gate"),
    towers: count(standing, "archer-tower", "cannon"),
    worth: worthFrom(hold.side),
  };
}
