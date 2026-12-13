import type { Creature } from "@atlas/shared";
import { type Pool, withTransaction } from "../db/pool";
import { loadUgcRules } from "./config";
import { type PlayerCreatureStatus, SET_STATUS_SQL } from "./creatures";

export const reportReasons = ["stolen-art", "offensive", "adult", "politics", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];

export class ReportError extends Error {
  constructor(
    public code: "not_found" | "own_card" | "already_reported" | "too_many" | "already_decided",
    message: string,
  ) {
    super(message);
  }
}

/**
 * A player complains about a player card. When `hideAfter` different players have open complaints,
 * the card leaves new lairs and recruiting until a moderator decides. Returns whether it got hidden now.
 */
export async function reportCard(
  pool: Pool,
  reporterId: string,
  creatureId: string,
  reason: ReportReason,
  text: string | null,
): Promise<{ hidden: boolean }> {
  const rules = loadUgcRules().reports;
  return withTransaction(pool, async (client) => {
    // Lock the reporter first: their daily quota is counted one complaint at a time, even across cards.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ugc-report:' || $1::text))", [reporterId]);
    // Then the card: counting and hiding happen one complaint at a time.
    const { rows } = await client.query<{ author_id: string | null; status: PlayerCreatureStatus }>(
      "SELECT author_id, status FROM ugc_creatures WHERE id = $1 FOR UPDATE",
      [creatureId],
    );
    const card = rows[0];
    if (!card || card.status === "removed") throw new ReportError("not_found", "Такої картки немає.");
    if (card.author_id === reporterId) throw new ReportError("own_card", "На свою картку скаржитись не можна.");
    const { rows: today } = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM ugc_reports WHERE reporter_id = $1 AND created_at > now() - interval '1 day'",
      [reporterId],
    );
    if ((today[0]?.n ?? 0) >= rules.perDay) {
      throw new ReportError("too_many", `Не більше ${rules.perDay} скарг на добу.`);
    }
    const inserted = await client.query(
      `INSERT INTO ugc_reports (creature_id, reporter_id, reason, text) VALUES ($1, $2, $3, $4)
       ON CONFLICT (creature_id, reporter_id) WHERE state = 'open' DO NOTHING`,
      [creatureId, reporterId, reason, text],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      throw new ReportError("already_reported", "Ти вже поскаржився на цю картку. Модератор розгляне.");
    }
    if (card.status !== "active") return { hidden: false };
    const { rows: open } = await client.query<{ n: number }>(
      "SELECT count(DISTINCT reporter_id)::int AS n FROM ugc_reports WHERE creature_id = $1 AND state = 'open'",
      [creatureId],
    );
    if ((open[0]?.n ?? 0) < rules.hideAfter) return { hidden: false };
    await client.query(SET_STATUS_SQL, [creatureId, "hidden"]);
    return { hidden: true };
  });
}

export interface ReportedCard {
  creature: Creature;
  status: PlayerCreatureStatus;
  reports: { reason: ReportReason; text: string | null; reporterName: string; createdAt: string }[];
}

/** Cards with open complaints, most complained about first. */
export async function reportedCards(pool: Pool): Promise<ReportedCard[]> {
  const { rows } = await pool.query<{
    creature: Creature;
    status: PlayerCreatureStatus;
    reports: { reason: ReportReason; text: string | null; reporterName: string; createdAt: string }[];
  }>(
    `SELECT c.creature, c.status,
            json_agg(json_build_object('reason', r.reason, 'text', r.text, 'reporterName', p.name,
                                       'createdAt', r.created_at) ORDER BY r.created_at) AS reports
     FROM ugc_reports r
     JOIN ugc_creatures c ON c.id = r.creature_id
     JOIN players p ON p.id = r.reporter_id
     WHERE r.state = 'open'
     GROUP BY c.id
     ORDER BY count(*) DESC, min(r.created_at)
     LIMIT 100`,
  );
  return rows;
}

/** The moderator's decision: keep the card (back to active) or take it out for good. Closes open complaints. */
export async function decideReports(
  pool: Pool,
  moderatorId: string,
  creatureId: string,
  decision: "keep" | "remove",
): Promise<void> {
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ status: PlayerCreatureStatus }>(
      "SELECT status FROM ugc_creatures WHERE id = $1 FOR UPDATE",
      [creatureId],
    );
    if (!rows[0]) throw new ReportError("not_found", "Такої картки немає.");
    if (rows[0].status === "removed") throw new ReportError("already_decided", "Картку вже знято з гри.");
    const status = decision === "keep" ? "active" : "removed";
    if (rows[0].status !== status) await client.query(SET_STATUS_SQL, [creatureId, status]);
    await client.query(
      `UPDATE ugc_reports SET state = $2, decided_by = $3, decided_at = now()
       WHERE creature_id = $1 AND state = 'open'`,
      [creatureId, decision === "keep" ? "kept" : "removed", moderatorId],
    );
  });
}
