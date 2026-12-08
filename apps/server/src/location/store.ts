import { type CellId, cellOf, type LatLng, type LocationSource } from "@atlas/shared";
import type { Pool } from "../db/pool";

export interface StoredLocation {
  cell: CellId;
  source: LocationSource;
  updatedAt: Date;
}

/**
 * Remembers which cell a player is in. Overwrites the previous one: the server never keeps
 * coordinates or a movement history (privacy, CLAUDE.md rule 7).
 */
export async function savePlayerCell(
  pool: Pool,
  playerId: string,
  point: LatLng,
  source: LocationSource,
): Promise<CellId> {
  const cell = cellOf(point);
  await pool.query(
    `INSERT INTO player_location (player_id, cell, source, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (player_id) DO UPDATE SET cell = EXCLUDED.cell, source = EXCLUDED.source, updated_at = now()`,
    [playerId, cell, source],
  );
  return cell;
}

export async function getPlayerCell(pool: Pool, playerId: string): Promise<StoredLocation | null> {
  const { rows } = await pool.query<{ cell: string; source: LocationSource; updated_at: Date }>(
    "SELECT cell, source, updated_at FROM player_location WHERE player_id = $1",
    [playerId],
  );
  const row = rows[0];
  return row ? { cell: row.cell, source: row.source, updatedAt: row.updated_at } : null;
}
