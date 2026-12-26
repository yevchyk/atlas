import { castleGround, type HomeField } from "@atlas/battle/field";
import { castleLevels } from "../battles/service";
import { gameNow } from "../clock";
import type { Pool } from "../db/pool";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { castlePlace, findCastle, nationOf } from "./fort";
import type { TileSource } from "./tiles";

/** «Під твоїм замком»: a ready battle on the streets by the player's own castle. Only its owner is told of them. */

/** The ground, or null for somebody who has no castle yet. */
export async function homeGround(pool: Pool, tiles: TileSource, playerId: string, log?: (msg: string) => void) {
  const castle = await findCastle(pool, "owner_id", playerId);
  if (!castle) return null;
  const place = await castlePlace(pool, tiles, castle, log);
  const ground = castleGround(place.map, place.spot, loadFieldContent().fort);
  if (!ground) throw new FieldError("no_ground", "Довкола замку немає місця для бою.");
  const hall = (await castleLevels(pool, castle.id, gameNow()))["town-hall"] ?? 1;
  return { ...ground, map: place.map, placeId: place.id, owner: { nation: await nationOf(pool, playerId), hall } };
}

export async function homeField(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  log?: (msg: string) => void,
): Promise<HomeField | null> {
  const home = await homeGround(pool, tiles, playerId, log);
  return home && { map: home.map, castle: { x: home.castle.x, y: home.castle.y } };
}
