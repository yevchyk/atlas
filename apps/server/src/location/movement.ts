import { cellOf, checkMovement, type LatLng, type MovementCheck } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { loadMovementConfig } from "./movement-config";
import { getPlayerCell } from "./store";

/**
 * Checks a new GPS report against the player's last accepted cell. A refused move is logged
 * (cells only) and the stored location stays where it was.
 */
export async function verifyMovement(
  pool: Pool,
  playerId: string,
  point: LatLng,
  now = Date.now(),
): Promise<MovementCheck | null> {
  const previous = await getPlayerCell(pool, playerId);
  // Nothing to compare with, or the last position came from the dev simulator (which teleports on purpose).
  if (!previous || previous.source === "simulator") return null;
  const check = checkMovement(
    { cell: previous.cell, at: previous.updatedAt.getTime() },
    { point, at: now },
    loadMovementConfig(),
  );
  if (!check.ok) {
    await pool.query(
      `INSERT INTO movement_flags (player_id, from_cell, to_cell, distance_meters, elapsed_seconds, speed_mps)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [playerId, previous.cell, cellOf(point), check.distanceMeters, check.elapsedSeconds, check.speedMps],
    );
  }
  return check;
}
