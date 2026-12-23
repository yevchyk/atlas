import { type Season, seasonPhase } from "@atlas/shared";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { loadSeasons } from "./seasons";

export interface WinnerInfo {
  seasonId: string;
  seasonName: string;
  place: number;
  printRun: number;
  printed: number;
}

/**
 * Decides the winners of every season whose voting has ended, exactly once (a row in ugc_season_results
 * marks it done; a lock keeps two requests from deciding together). Lazy: runs whenever someone looks.
 * Ties go to the card approved earlier. Returns the ids of seasons decided by this call.
 */
export async function ensureSeasonResults(pool: Pool, now = gameNow()): Promise<string[]> {
  const finished = loadSeasons().seasons.filter((s) => seasonPhase(s, now) === "finished");
  if (finished.length === 0) return [];
  const { rows } = await pool.query<{ season_id: string }>(
    "SELECT season_id FROM ugc_season_results WHERE season_id = ANY($1::text[])",
    [finished.map((s) => s.id)],
  );
  const done = new Set(rows.map((r) => r.season_id));
  const decided: string[] = [];
  for (const season of finished.filter((s) => !done.has(s.id))) {
    if (await decideSeason(pool, season)) decided.push(season.id);
  }
  return decided;
}

async function decideSeason(pool: Pool, season: Season): Promise<boolean> {
  return withTransaction(pool, async (client: PoolClient) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('season-results:' || $1::text))", [season.id]);
    const inserted = await client.query(
      "INSERT INTO ugc_season_results (season_id) VALUES ($1) ON CONFLICT DO NOTHING",
      [season.id],
    );
    if ((inserted.rowCount ?? 0) === 0) return false;
    await client.query(
      `INSERT INTO ugc_season_winners (season_id, creature_id, place, votes, print_run)
       SELECT $1, id, row_number() OVER (ORDER BY votes DESC, approved_at, id), votes, $4
       FROM (
         SELECT c.id, c.approved_at, count(v.voter_id)::int AS votes
         FROM ugc_creatures c
         JOIN ugc_votes v ON v.creature_id = c.id AND v.season_id = $1
         WHERE c.status <> 'removed' AND c.approved_at >= $2 AND c.approved_at < $3
         GROUP BY c.id
       ) ranked
       ORDER BY votes DESC, approved_at, id
       LIMIT $5`,
      [season.id, season.cardsFrom, season.votingEnd, season.printRun, season.winners],
    );
    return true;
  });
}

/** Winner titles by creature id. A card can win in more than one season; the best place is kept. */
export async function winnerInfo(db: Pool | PoolClient): Promise<Map<string, WinnerInfo>> {
  const names = new Map(loadSeasons().seasons.map((s) => [s.id, s.name]));
  const { rows } = await db.query<{
    season_id: string;
    creature_id: string;
    place: number;
    print_run: number;
    printed: number;
  }>("SELECT season_id, creature_id, place, print_run, printed FROM ugc_season_winners ORDER BY place DESC");
  const result = new Map<string, WinnerInfo>();
  for (const r of rows) {
    result.set(r.creature_id, {
      seasonId: r.season_id,
      seasonName: names.get(r.season_id) ?? r.season_id,
      place: r.place,
      printRun: r.print_run,
      printed: r.printed,
    });
  }
  return result;
}

/**
 * Takes the next numbered copy of a winner (for recruiting, issue #123). Atomic: never past the print run,
 * however many players recruit at once. Null when the run is sold out or the card is no winner.
 */
export async function takePrintNumber(client: PoolClient, creatureId: string): Promise<number | null> {
  const { rows } = await client.query<{ printed: number }>(
    `UPDATE ugc_season_winners SET printed = printed + 1
     WHERE (season_id, creature_id) = (
       SELECT season_id, creature_id FROM ugc_season_winners
       WHERE creature_id = $1 AND printed < print_run ORDER BY place LIMIT 1
     ) AND printed < print_run
     RETURNING printed`,
    [creatureId],
  );
  return rows[0]?.printed ?? null;
}
