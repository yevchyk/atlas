import { type PlayerProgress, playerLevelFromXp, playerProgress } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { loadPlayerConfig } from "./config";

/** The player has learned something. The level follows from the experience and never goes down. */
export async function addPlayerXp(client: PoolClient, playerId: string, xp: number): Promise<void> {
  if (xp <= 0) return;
  const { rows } = await client.query<{ xp: number }>("UPDATE players SET xp = xp + $2 WHERE id = $1 RETURNING xp", [
    playerId,
    Math.round(xp),
  ]);
  const level = playerLevelFromXp(rows[0]?.xp ?? 0, loadPlayerConfig().rules);
  await client.query("UPDATE players SET level = $2 WHERE id = $1 AND level < $2", [playerId, level]);
}

export async function getProgress(db: Pool | PoolClient, playerId: string): Promise<PlayerProgress> {
  const { rows } = await db.query<{ xp: number }>("SELECT xp FROM players WHERE id = $1", [playerId]);
  return playerProgress(rows[0]?.xp ?? 0, loadPlayerConfig().rules);
}
