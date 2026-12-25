import type { DuelScore } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";

/** How often each of two players has won their friendly battles, whoever came to whom, as `me` counts it. */
export async function duelScore(db: Pool | PoolClient, me: string, other: string): Promise<DuelScore> {
  const { rows } = await db.query<DuelScore>(
    `SELECT count(*) FILTER (WHERE (player_id = $1) = (winner = side))::int AS own,
            count(*) FILTER (WHERE (player_id = $1) <> (winner = side))::int AS foe
     FROM field_battles
     WHERE kind = 'duel' AND status = 'finished' AND winner <> 'draw'
       AND ((player_id = $1 AND owner_id = $2) OR (player_id = $2 AND owner_id = $1))`,
    [me, other],
  );
  return rows[0] as DuelScore;
}
