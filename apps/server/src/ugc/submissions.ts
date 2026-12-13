import {
  assertTransition,
  type CreatureDraft,
  checkDraft,
  type DraftProblem,
  type SubmissionState,
  type SubmissionView,
} from "@atlas/shared";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { artUrl } from "./art-routes";
import { loadUgcRules } from "./config";

export type SubmissionErrorCode =
  | "not_found"
  | "not_editable"
  | "too_many_drafts"
  | "invalid_art"
  | "invalid_draft"
  | "terms_required"
  | "weekly_limit";

export class SubmissionError extends Error {
  constructor(
    public code: SubmissionErrorCode,
    message: string,
    public problems: DraftProblem[] = [],
  ) {
    super(message);
  }
}

/** What happens right after a submission: the content filter's verdict (issue U7). */
export interface ScreenResult {
  verdict: "pass" | "reject" | "review";
  reasons: string[];
}
export type ScreenSubmission = (draft: CreatureDraft) => Promise<ScreenResult>;

/** Until the content filter exists, everything goes to a moderator. */
export const sendEverythingToReview: ScreenSubmission = async () => ({ verdict: "review", reasons: [] });

interface Row {
  id: string;
  author_id: string;
  state: SubmissionState;
  draft: CreatureDraft;
  art_id: string | null;
  reason: string | null;
  submitted_at: Date | null;
  decided_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = "id, author_id, state, draft, art_id, reason, submitted_at, decided_at, created_at, updated_at";

export const toView = (r: Row): SubmissionView => ({
  id: r.id,
  state: r.state,
  draft: r.draft,
  art: r.art_id ? { id: r.art_id, url: artUrl(r.art_id) } : null,
  reason: r.reason,
  submittedAt: r.submitted_at?.toISOString() ?? null,
  decidedAt: r.decided_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

const draftContext = () => {
  const content = loadContent();
  return {
    abilities: new Map(content.abilities.map((a) => [a.id, a])),
    factionIds: new Set(content.factions.map((f) => f.id)),
    rules: loadUgcRules(),
  };
};

/** Locks the author's submissions, so limits are counted and changed one request at a time. */
const lockAuthor = (client: PoolClient, authorId: string) =>
  client.query("SELECT pg_advisory_xact_lock(hashtext('ugc-sub:' || $1::text))", [authorId]);

async function assertOwnArt(client: PoolClient, authorId: string, artId: string | null) {
  if (!artId) return;
  const { rows } = await client.query("SELECT 1 FROM ugc_art WHERE id = $1 AND owner_id = $2", [artId, authorId]);
  if (!rows[0]) throw new SubmissionError("invalid_art", "Такої картинки немає серед твоїх завантажень.");
}

async function lockOwn(client: PoolClient, authorId: string, id: string): Promise<Row> {
  const { rows } = await client.query<Row>(
    `SELECT ${COLUMNS} FROM ugc_submissions WHERE id = $1 AND author_id = $2 FOR UPDATE`,
    [id, authorId],
  );
  if (!rows[0]) throw new SubmissionError("not_found", "Заявки немає.");
  return rows[0];
}

export async function createDraft(
  pool: Pool,
  authorId: string,
  draft: CreatureDraft,
  artId: string | null,
): Promise<SubmissionView> {
  return withTransaction(pool, async (client) => {
    await lockAuthor(client, authorId);
    const { rows: open } = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM ugc_submissions WHERE author_id = $1 AND state = 'draft'",
      [authorId],
    );
    const rules = loadUgcRules();
    const max = rules.maxOpenDrafts;
    if ((open[0]?.n ?? 0) >= max) {
      throw new SubmissionError("too_many_drafts", `Не більше ${max} чернеток. Подай або видали старі.`);
    }
    const { rows: today } = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM ugc_submissions WHERE author_id = $1 AND created_at > now() - interval '1 day'",
      [authorId],
    );
    if ((today[0]?.n ?? 0) >= rules.draftsPerDay) {
      throw new SubmissionError("too_many_drafts", `Не більше ${rules.draftsPerDay} нових чернеток на добу.`);
    }
    await assertOwnArt(client, authorId, artId);
    const { rows } = await client.query<Row>(
      `INSERT INTO ugc_submissions (author_id, draft, art_id) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
      [authorId, draft, artId],
    );
    return toView(rows[0] as Row);
  });
}

export async function updateDraft(
  pool: Pool,
  authorId: string,
  id: string,
  draft: CreatureDraft,
  artId: string | null,
): Promise<SubmissionView> {
  return withTransaction(pool, async (client) => {
    const row = await lockOwn(client, authorId, id);
    if (row.state !== "draft") throw new SubmissionError("not_editable", "Подану заявку вже не змінити.");
    await assertOwnArt(client, authorId, artId);
    const { rows } = await client.query<Row>(
      `UPDATE ugc_submissions SET draft = $2, art_id = $3, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [id, draft, artId],
    );
    return toView(rows[0] as Row);
  });
}

/** Submissions sent in the last 7 days, withdrawn ones included: withdrawing does not give a slot back. */
export async function submissionsThisWeek(db: Pool | PoolClient, authorId: string, now = new Date()) {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM ugc_submissions WHERE author_id = $1 AND submitted_at > $2::timestamptz - interval '7 days'",
    [authorId, now],
  );
  return rows[0]?.n ?? 0;
}

export async function submit(
  pool: Pool,
  authorId: string,
  id: string,
  acceptedTermsVersion: string | undefined,
  screen: ScreenSubmission = sendEverythingToReview,
  now = new Date(),
): Promise<SubmissionView> {
  const rules = loadUgcRules();
  return withTransaction(pool, async (client) => {
    await lockAuthor(client, authorId);
    const row = await lockOwn(client, authorId, id);
    assertTransitionOr(row.state, "submitted");
    if (acceptedTermsVersion !== rules.terms.version) {
      throw new SubmissionError("terms_required", "Потрібна згода з умовами.");
    }
    const check = checkDraft(row.draft, draftContext());
    if (!check.complete) {
      throw new SubmissionError("invalid_draft", "У чернетці є зауваження.", check.problems);
    }
    if (!row.art_id) throw new SubmissionError("invalid_draft", "Додай арт.", []);
    if ((await submissionsThisWeek(client, authorId, now)) >= rules.submissionsPerWeek) {
      throw new SubmissionError(
        "weekly_limit",
        `Не більше ${rules.submissionsPerWeek} заявок за 7 днів. Спробуй трохи пізніше.`,
      );
    }
    const result = await screen(check.complete);
    const next: SubmissionState = result.verdict === "reject" ? "ai_rejected" : "pending_review";
    assertTransition("submitted", next);
    const { rows } = await client.query<Row>(
      `UPDATE ugc_submissions
       SET state = $2, draft = $3, terms_version = $4, submitted_at = $5, updated_at = $5,
           filter_flags = $6, reason = $7, decided_at = CASE WHEN $2 = 'ai_rejected' THEN $5::timestamptz END
       WHERE id = $1 RETURNING ${COLUMNS}`,
      [
        id,
        next,
        check.complete,
        rules.terms.version,
        now,
        JSON.stringify(result.reasons),
        next === "ai_rejected" ? result.reasons.join("; ") || "Фільтр не пропустив заявку." : null,
      ],
    );
    return toView(rows[0] as Row);
  });
}

export async function withdraw(pool: Pool, authorId: string, id: string): Promise<SubmissionView> {
  return withTransaction(pool, async (client) => {
    const row = await lockOwn(client, authorId, id);
    assertTransitionOr(row.state, "withdrawn");
    const { rows } = await client.query<Row>(
      `UPDATE ugc_submissions SET state = 'withdrawn', updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [id],
    );
    return toView(rows[0] as Row);
  });
}

export async function listMine(pool: Pool, authorId: string): Promise<SubmissionView[]> {
  const { rows } = await pool.query<Row>(
    `SELECT ${COLUMNS} FROM ugc_submissions WHERE author_id = $1 AND state <> 'withdrawn'
     ORDER BY created_at DESC LIMIT 100`,
    [authorId],
  );
  return rows.map(toView);
}

function assertTransitionOr(from: SubmissionState, to: SubmissionState) {
  try {
    assertTransition(from, to);
  } catch {
    throw new SubmissionError("not_editable", "Цю заявку вже не змінити.");
  }
}
