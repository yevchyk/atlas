import type { Pool } from "../db/pool";

/**
 * Gold a player has earned and spent, without the gifts of new levels: what a battle pays can be checked whether or
 * not it happened to bring a level.
 */
export async function goldBesideLevels(pool: Pool, playerId: string): Promise<number> {
  const { rows } = await pool.query<{ sum: string | null }>(
    "SELECT sum(delta) FROM wallet_ledger WHERE player_id = $1 AND resource = 'gold' AND reason <> 'level'",
    [playerId],
  );
  return Number(rows[0]?.sum ?? 0);
}
