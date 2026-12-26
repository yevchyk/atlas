import type { OwnHouse, OwnHouses } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";

/** The houses of a player as they are written down. */

export async function readHouses(db: Pool | PoolClient, playerId: string): Promise<OwnHouses> {
  const { rows } = await db.query<{
    dwelling: string;
    level: number;
    since: Record<string, number>;
    archived_at: Date | null;
  }>("SELECT dwelling, level, since, archived_at FROM army_dwellings WHERE player_id = $1", [playerId]);
  return new Map(
    rows.map((r) => [
      r.dwelling,
      { level: r.level, since: r.since, archivedAt: r.archived_at ? r.archived_at.getTime() : null },
    ]),
  );
}

export async function writeHouse(
  client: PoolClient,
  playerId: string,
  id: string,
  { level, since, archivedAt }: OwnHouse,
): Promise<void> {
  await client.query(
    `INSERT INTO army_dwellings (player_id, dwelling, level, since, archived_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (player_id, dwelling)
     DO UPDATE SET level = EXCLUDED.level, since = EXCLUDED.since, archived_at = EXCLUDED.archived_at`,
    [playerId, id, level, JSON.stringify(since), archivedAt === null ? null : new Date(archivedAt)],
  );
}
