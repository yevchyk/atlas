import { type FortPiece, type LatLng, type WallsView, wallsOf } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { loadFieldContent } from "./content";

/** The field around a castle belongs to its public point: one that has moved starts on new ground. */
export const castleKey = ({ id, lat, lng }: LatLng & { id: string }): string =>
  `castle:${id}:${lat.toFixed(5)}:${lng.toFixed(5)}`;

/** What stands of the owner's walls now, for the look of the yard. Asks for no map: the yard opens at once. */
export async function standingWalls(db: Pool | PoolClient, castleId: string): Promise<WallsView> {
  const { rows } = await db.query<LatLng & { pieces: FortPiece[]; key: string }>(
    `SELECT f.pieces, p.key, ST_Y(c.public_location) AS lat, ST_X(c.public_location) AS lng
     FROM castle_forts f JOIN castles c ON c.id = f.castle_id JOIN field_places p ON p.id = f.place_id
     WHERE f.castle_id = $1`,
    [castleId],
  );
  const [fort] = rows;
  const here = fort !== undefined && fort.key === castleKey({ ...fort, id: castleId });
  return wallsOf(here ? fort.pieces : [], loadFieldContent().fort.limits[0]?.fence ?? 1);
}
