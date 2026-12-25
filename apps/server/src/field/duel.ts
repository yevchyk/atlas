import {
  castleGround,
  champions,
  type DuelPreview,
  duelScenario,
  type Hosts,
  type LairAttack,
} from "@atlas/battle/field";
import { cellCenter, distanceMeters, type FieldMap } from "@atlas/shared";
import { bandsAtHome } from "../army/bands";
import { gameSources } from "../army/forge";
import { drillsPaid } from "../army/service";
import { castleLevels } from "../battles/service";
import { gameNow } from "../clock";
import type { Pool } from "../db/pool";
import { getPlayerCell } from "../location/store";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { type CastleRow, castlePlace, findCastle, nationOf } from "./fort";
import { duelScore } from "./score";
import type { FieldBattleRow } from "./service";
import { contextOf, headCount, launch, newSeed, worthOf } from "./start";
import type { TileSource } from "./tiles";

/** «Герць»: a friendly battle with a copy of a neighbour's army. Nobody falls for good, nothing is taken. */

/** Somebody else's castle: nobody comes to blows with themselves. */
async function neighbour(pool: Pool, playerId: string, castleId: string): Promise<CastleRow> {
  const castle = await findCastle(pool, "id", castleId);
  if (!castle) throw new FieldError("not_found", "Такого замку немає.");
  if (castle.owner_id === playerId) throw new FieldError("own_castle", "Це твій двір. На герць кличуть сусідів.");
  return castle;
}

/** A copy of those who are at the neighbour's home now. When everybody is away, the youngest of the castle come out. */
async function hostsAt(pool: Pool, castle: CastleRow) {
  const { rows } = await pool.query<{ army: Record<string, number> }>(
    "SELECT army FROM army_players WHERE player_id = $1",
    [castle.owner_id],
  );
  const nation = await nationOf(pool, castle.owner_id);
  const { troops } = await gameSources(pool);
  const home = champions(rows[0]?.army ?? {}, await bandsAtHome(pool, castle.owner_id), troops);
  return {
    nation,
    champions: home.length > 0 ? home : champions(loadFieldContent().campaign.starter[nation] ?? {}, [], troops),
  };
}

/** Whether a victory in a practice battle still pays today. */
async function pays(pool: Pool, playerId: string, now: number): Promise<boolean> {
  const { rows } = await pool.query<{ drill_day: number; drill_count: number }>(
    "SELECT drill_day, drill_count FROM army_players WHERE player_id = $1",
    [playerId],
  );
  return !rows[0] || drillsPaid(rows[0], now) < loadFieldContent().campaign.paidDrillsPerDay;
}

export async function previewDuel(
  pool: Pool,
  playerId: string,
  castleId: string,
  now = gameNow(),
): Promise<DuelPreview> {
  const castle = await neighbour(pool, playerId, castleId);
  const { duel: rules } = loadFieldContent();
  const hosts = await hostsAt(pool, castle);
  return {
    id: castle.id,
    owner: castle.owner_name,
    foes: [...new Set(hosts.champions.map((s) => s.troop))],
    format: rules.format,
    even: rules.even,
    loot: (await pays(pool, playerId, now)) ? rules.win : {},
    score: await duelScore(pool, playerId, castle.owner_id),
  };
}

/**
 * The streets around the castle for a guest who sees it on their map. Anybody else, and whoever comes where there is
 * no room, fights on a ready field: a real one has the name of its street and town, and a yard keeps that to itself.
 */
async function groundFor(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  castle: CastleRow,
  log?: (msg: string) => void,
): Promise<{ map: FieldMap; placeId: string | null; castle: Hosts["castle"] }> {
  const { duel: rules, fort, maps } = loadFieldContent();
  const here = await getPlayerCell(pool, playerId);
  if (here && distanceMeters(cellCenter(here.cell), castle) <= rules.near) {
    const place = await castlePlace(pool, tiles, castle, log).catch((error: unknown) => {
      if (error instanceof FieldError) return null;
      throw error;
    });
    const ground = place && castleGround(place.map, place.spot, fort);
    if (ground) return { map: place.map, placeId: place.id, castle: ground.castle };
  }
  const map = maps.get(rules.field) as FieldMap;
  const middle = { x: map.size / 2, y: map.size / 2 };
  const ground = castleGround(map, middle, fort) as NonNullable<ReturnType<typeof castleGround>>;
  return { map, placeId: null, castle: ground.castle };
}

/**
 * Calls a neighbour's army out. The guest may be anywhere: the yard is open to everybody. The neighbour hears of it
 * when it is over and can look at the battle meanwhile.
 */
export async function startDuel(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  castleId: string,
  { squads, leader }: LairAttack,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<FieldBattleRow> {
  const castle = await neighbour(pool, playerId, castleId);
  const { duel: rules } = loadFieldContent();
  const context = await contextOf(pool);
  // Fighters are counted before the map is asked for: a wrong army should not make anybody wait.
  headCount(squads, context.troops);
  const ground = await groundFor(pool, tiles, playerId, castle, log);
  const { rows } = await pool.query<{ name: string }>("SELECT name FROM players WHERE id = $1", [playerId]);
  const scenario = duelScenario(
    ground.map,
    {
      name: castle.owner_name,
      hall: (await castleLevels(pool, castle.id, now))["town-hall"] ?? 1,
      castle: ground.castle,
      ...(await hostsAt(pool, castle)),
    },
    { name: rows[0]?.name ?? "Гість", worth: worthOf(squads, context.troops) },
    rules,
    context.troops,
  );
  return launch(pool, playerId, context, {
    kind: "duel",
    target: castle.id,
    scenario,
    made: true,
    map: ground.map,
    placeId: ground.placeId,
    seed: newSeed(),
    own: { squads, leader },
    // Nobody leaves the neighbour's castle: it is their copy that fights.
    prepare: async () => ({ scenario, owner: { id: castle.owner_id, sent: {} } }),
  });
}
