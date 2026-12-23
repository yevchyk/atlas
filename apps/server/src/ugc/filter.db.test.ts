import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CreatureDraft } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadUgcRules } from "./config";
import { makePng, sampleDraft } from "./test-images";

describe.skipIf(!hasTestDatabase)("content filter on submit (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let unfiltered: FastifyInstance;
  let dir: string;
  let n = 0;

  const submitAs = async (target: FastifyInstance, draft: CreatureDraft) => {
    const response = await target.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: `f${++n}@test.dev`, password: "correct horse battery", name: `Автор ${n}` },
    });
    const cookie = `${SESSION_COOKIE}=${String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1]}`;
    const art = await target.inject({
      method: "POST",
      url: "/ugc/art",
      headers: { cookie, "content-type": "image/png" },
      payload: makePng(300, 300),
    });
    const created = await target.inject({
      method: "POST",
      url: "/ugc/submissions",
      headers: { cookie },
      payload: { draft, artId: art.json().art.id },
    });
    const id = created.json().submission.id;
    const sent = await target.inject({
      method: "POST",
      url: `/ugc/submissions/${id}/submit`,
      headers: { cookie },
      payload: { acceptTerms: loadUgcRules().terms.version },
    });
    const { rows } = await db.pool.query("SELECT filter_flags FROM ugc_submissions WHERE id = $1", [id]);
    return { submission: sent.json().submission, flags: rows[0]?.filter_flags as string[] };
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-filter-"));
    app = buildApp({ config: { ...loadConfig({}), uploadDir: dir }, pool: db.pool });
    unfiltered = buildApp({ config: { ...loadConfig({}), uploadDir: dir, contentFilter: "off" }, pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await unfiltered?.close();
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("sends a clean card to a moderator without flags", async () => {
    const { submission, flags } = await submitAs(app, sampleDraft);
    expect(submission.state).toBe("pending_review");
    expect(flags).toEqual([]);
  });

  it("rejects a card with a banned word and says why", async () => {
    const { submission } = await submitAs(app, { ...sampleDraft, lore: "Вірний слуга Путіна з болота." });
    expect(submission).toMatchObject({ state: "ai_rejected", reason: "Політичні діячі держави-агресора" });
    expect(submission.decidedAt).not.toBeNull();
  });

  it("passes a doubtful card to the moderator with a flag", async () => {
    const { submission, flags } = await submitAs(app, { ...sampleDraft, lore: "Пам'ятає Мазепу й стереже Батурин." });
    expect(submission.state).toBe("pending_review");
    expect(flags).toEqual(["Історична постать: перевірити, чи шанобливо"]);
  });

  it("sends everything to a moderator when the filter is off", async () => {
    const { submission } = await submitAs(unfiltered, { ...sampleDraft, lore: "Вірний слуга Путіна з болота." });
    expect(submission.state).toBe("pending_review");
  });
});
