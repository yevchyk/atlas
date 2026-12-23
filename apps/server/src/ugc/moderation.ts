import {
  assertTransition,
  type CreatureDraft,
  checkDraft,
  type DraftProblem,
  type SubmissionView,
} from "@atlas/shared";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { artUrl } from "./art-routes";
import { loadUgcRules } from "./config";

export class ModerationError extends Error {
  constructor(
    public code: "not_found" | "already_decided" | "own_submission" | "invalid_edit",
    message: string,
    public problems: DraftProblem[] = [],
  ) {
    super(message);
  }
}

export interface QueueItem {
  id: string;
  authorName: string;
  draft: CreatureDraft;
  art: { id: string; url: string } | null;
  filterFlags: string[];
  cost: number;
  budget: number | null;
  submittedAt: string;
  /** How many of this author's cards were approved and rejected before: helps judge a newcomer. */
  authorHistory: { approved: number; rejected: number };
}

export interface ApprovedSubmission {
  id: string;
  authorId: string;
  authorName: string;
  draft: CreatureDraft;
  artId: string | null;
}

/** Runs inside the approval transaction: issue U9 turns the card into a creature here. */
export type OnApproved = (client: PoolClient, submission: ApprovedSubmission) => Promise<void>;

const draftContext = () => {
  const content = loadContent();
  return {
    abilities: new Map(content.abilities.map((a) => [a.id, a])),
    factionIds: new Set(content.factions.map((f) => f.id)),
    rules: loadUgcRules(),
  };
};

/** Oldest first, so nobody waits forever. */
export async function moderationQueue(pool: Pool): Promise<QueueItem[]> {
  const { rows } = await pool.query<{
    id: string;
    author_name: string;
    draft: CreatureDraft;
    art_id: string | null;
    filter_flags: string[];
    submitted_at: Date;
    approved: number;
    rejected: number;
  }>(
    `SELECT s.id, p.name AS author_name, s.draft, s.art_id, s.filter_flags, s.submitted_at,
            (SELECT count(*)::int FROM ugc_submissions o WHERE o.author_id = s.author_id AND o.state = 'approved') AS approved,
            (SELECT count(*)::int FROM ugc_submissions o
              WHERE o.author_id = s.author_id AND o.state IN ('rejected', 'ai_rejected')) AS rejected
     FROM ugc_submissions s JOIN players p ON p.id = s.author_id
     WHERE s.state = 'pending_review'
     ORDER BY s.submitted_at ASC
     LIMIT 100`,
  );
  const context = draftContext();
  return rows.map((r) => {
    const check = checkDraft(r.draft, context);
    return {
      id: r.id,
      authorName: r.author_name,
      draft: r.draft,
      art: r.art_id ? { id: r.art_id, url: artUrl(r.art_id) } : null,
      filterFlags: r.filter_flags,
      cost: check.cost,
      budget: check.budget,
      submittedAt: r.submitted_at.toISOString(),
      authorHistory: { approved: r.approved, rejected: r.rejected },
    };
  });
}

async function lockPending(client: PoolClient, id: string, moderatorId: string) {
  const { rows } = await client.query<{
    id: string;
    author_id: string;
    author_name: string;
    state: SubmissionView["state"];
    draft: CreatureDraft;
    art_id: string | null;
  }>(
    `SELECT s.id, s.author_id, p.name AS author_name, s.state, s.draft, s.art_id
     FROM ugc_submissions s JOIN players p ON p.id = s.author_id
     WHERE s.id = $1 FOR UPDATE OF s`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new ModerationError("not_found", "Заявки немає.");
  if (row.author_id === moderatorId) {
    throw new ModerationError("own_submission", "Свою картку модерує хтось інший.");
  }
  if (row.state !== "pending_review") {
    throw new ModerationError("already_decided", "Цю заявку вже розглянули.");
  }
  return row;
}

export async function approveSubmission(
  pool: Pool,
  moderatorId: string,
  id: string,
  edits: { name?: string; lore?: string },
  onApproved?: OnApproved,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    const row = await lockPending(client, id, moderatorId);
    assertTransition(row.state, "approved");
    const draft: CreatureDraft = { ...row.draft };
    const changed: Record<string, [string | undefined, string]> = {};
    for (const field of ["name", "lore"] as const) {
      const value = edits[field]?.trim();
      if (value !== undefined && value !== draft[field]) {
        changed[field] = [draft[field], value];
        draft[field] = value;
      }
    }
    const check = checkDraft(draft, draftContext());
    if (!check.complete)
      throw new ModerationError("invalid_edit", "Після правок картка не проходить правила.", check.problems);
    await client.query(
      `UPDATE ugc_submissions SET state = 'approved', draft = $2, decided_at = now(), decided_by = $3, updated_at = now()
       WHERE id = $1`,
      [id, check.complete, moderatorId],
    );
    await client.query(
      "INSERT INTO moderation_actions (submission_id, moderator_id, action, edits) VALUES ($1, $2, 'approve', $3)",
      [id, moderatorId, JSON.stringify(changed)],
    );
    await onApproved?.(client, {
      id,
      authorId: row.author_id,
      authorName: row.author_name,
      draft: check.complete,
      artId: row.art_id,
    });
  });
}

export async function rejectSubmission(pool: Pool, moderatorId: string, id: string, reason: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    const row = await lockPending(client, id, moderatorId);
    assertTransition(row.state, "rejected");
    await client.query(
      `UPDATE ugc_submissions SET state = 'rejected', reason = $2, decided_at = now(), decided_by = $3, updated_at = now()
       WHERE id = $1`,
      [id, reason, moderatorId],
    );
    await client.query(
      "INSERT INTO moderation_actions (submission_id, moderator_id, action, reason) VALUES ($1, $2, 'reject', $3)",
      [id, moderatorId, reason],
    );
  });
}

export interface ModerationLogEntry {
  action: "approve" | "reject";
  moderatorName: string | null;
  reason: string | null;
  edits: Record<string, [string | undefined, string]>;
  createdAt: string;
}

export async function moderationLog(pool: Pool, submissionId: string): Promise<ModerationLogEntry[]> {
  const { rows } = await pool.query<{
    action: "approve" | "reject";
    moderator_name: string | null;
    reason: string | null;
    edits: ModerationLogEntry["edits"];
    created_at: Date;
  }>(
    `SELECT a.action, p.name AS moderator_name, a.reason, a.edits, a.created_at
     FROM moderation_actions a LEFT JOIN players p ON p.id = a.moderator_id
     WHERE a.submission_id = $1 ORDER BY a.created_at`,
    [submissionId],
  );
  return rows.map((r) => ({
    action: r.action,
    moderatorName: r.moderator_name,
    reason: r.reason,
    edits: r.edits,
    createdAt: r.created_at.toISOString(),
  }));
}
