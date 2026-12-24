import type { ProblemReport, ProblemReportView } from "@atlas/shared";
import type { Pool } from "../db/pool";

const PER_DAY = 20;

/** Keeps what a player wrote. False when they have already written too much today. */
export async function saveReport(pool: Pool, playerId: string, report: ProblemReport): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO problem_reports (player_id, text, screen, device)
     SELECT $1, $2, $3, $4
     WHERE (SELECT count(*) FROM problem_reports
            WHERE player_id = $1 AND created_at > now() - interval '1 day') < $5`,
    [playerId, report.text, report.screen, report.device, PER_DAY],
  );
  return rowCount === 1;
}

/** The newest first; those already dealt with go last. */
export async function listReports(pool: Pool, limit = 200): Promise<ProblemReportView[]> {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    text: string;
    screen: string;
    device: string;
    created_at: Date;
    done_at: Date | null;
  }>(
    `SELECT r.id, p.name, r.text, r.screen, r.device, r.created_at, r.done_at
     FROM problem_reports r JOIN players p ON p.id = r.player_id
     ORDER BY r.done_at IS NOT NULL, r.id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    player: r.name,
    text: r.text,
    screen: r.screen,
    device: r.device,
    at: r.created_at.toISOString(),
    done: r.done_at !== null,
  }));
}

export async function markReport(pool: Pool, id: number, done: boolean): Promise<boolean> {
  const { rowCount } = await pool.query(
    "UPDATE problem_reports SET done_at = CASE WHEN $2 THEN now() END WHERE id = $1",
    [id, done],
  );
  return rowCount === 1;
}
