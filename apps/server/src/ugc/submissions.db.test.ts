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

describe.skipIf(!hasTestDatabase)("card submissions (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let dir: string;
  let n = 0;
  const terms = loadUgcRules().terms.version;

  const register = async () => {
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: `author${++n}@test.dev`, password: "correct horse battery", name: `Автор ${n}` },
    });
    const token = String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
    return { cookie: `${SESSION_COOKIE}=${token}`, id: response.json().player.id as string };
  };

  const call = (cookie: string, method: "GET" | "POST" | "PUT", url: string, payload?: Record<string, unknown>) =>
    app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload }) });

  const uploadArt = async (cookie: string) =>
    (
      await app.inject({
        method: "POST",
        url: "/ugc/art",
        headers: { cookie, "content-type": "image/png" },
        payload: makePng(300, 300),
      })
    ).json().art.id as string;

  const newDraft = async (cookie: string, draft: CreatureDraft = sampleDraft, withArt = true) => {
    const artId = withArt ? await uploadArt(cookie) : null;
    const response = await call(cookie, "POST", "/ugc/submissions", { draft, artId });
    expect(response.statusCode).toBe(201);
    return response.json().submission.id as string;
  };

  const submitIt = (cookie: string, id: string, acceptTerms: string | null = terms) =>
    call(cookie, "POST", `/ugc/submissions/${id}/submit`, acceptTerms ? { acceptTerms } : {});

  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-sub-"));
    app = buildApp({ config: { ...loadConfig({}), uploadDir: dir }, pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("goes draft → edit → submit → waiting for a moderator, and the author sees it", async () => {
    const { cookie } = await register();
    const id = await newDraft(cookie, { name: "Рак" });
    const edited = await call(cookie, "PUT", `/ugc/submissions/${id}`, {
      draft: sampleDraft,
      artId: await uploadArt(cookie),
    });
    expect(edited.json().submission.draft.name).toBe(sampleDraft.name);

    const sent = await submitIt(cookie, id);
    expect(sent.statusCode).toBe(200);
    expect(sent.json().submission).toMatchObject({ state: "pending_review", reason: null });

    const mine = (await call(cookie, "GET", "/ugc/submissions/mine")).json();
    expect(mine.submissions[0]).toMatchObject({ id, state: "pending_review" });
    expect(mine.week).toEqual({ used: 1, limit: loadUgcRules().submissionsPerWeek });

    const again = await call(cookie, "PUT", `/ugc/submissions/${id}`, { draft: sampleDraft, artId: null });
    expect(again.statusCode).toBe(409);
  });

  it("needs the terms, a complete draft and art", async () => {
    const { cookie } = await register();
    const id = await newDraft(cookie);
    expect((await submitIt(cookie, id, null)).json().error).toBe("terms_required");
    expect((await submitIt(cookie, id, "old-version")).json().error).toBe("terms_required");

    const overBudget = await newDraft(cookie, { ...sampleDraft, stats: { hp: 150, attack: 9, defense: 9, speed: 5 } });
    const refused = await submitIt(cookie, overBudget);
    expect(refused.statusCode).toBe(400);
    expect(refused.json().problems[0].message).toContain("Перевищено бюджет");

    const noArt = await newDraft(cookie, sampleDraft, false);
    expect((await submitIt(cookie, noArt)).json().message).toBe("Додай арт.");
  });

  it("allows only the author's own art and own submissions", async () => {
    const author = await register();
    const other = await register();
    const id = await newDraft(author.cookie);
    expect((await submitIt(other.cookie, id)).statusCode).toBe(404);
    expect((await call(other.cookie, "POST", `/ugc/submissions/${id}/withdraw`)).statusCode).toBe(404);
    const stolen = await call(other.cookie, "POST", "/ugc/submissions", {
      draft: sampleDraft,
      artId: await uploadArt(author.cookie),
    });
    expect(stolen.json().error).toBe("invalid_art");
  });

  it("limits submissions per 7 days, withdrawn ones included, also in parallel", async () => {
    const { cookie } = await register();
    const limit = loadUgcRules().submissionsPerWeek;
    const ids = [];
    for (let i = 0; i < limit + 2; i++) ids.push(await newDraft(cookie));

    const first = ids[0] as string;
    await submitIt(cookie, first);
    expect((await call(cookie, "POST", `/ugc/submissions/${first}/withdraw`)).json().submission.state).toBe(
      "withdrawn",
    );

    const results = await Promise.all(ids.slice(1).map((id) => submitIt(cookie, id)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(limit - 1);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(2);

    // A week later the window has moved on.
    await db.pool.query("UPDATE ugc_submissions SET submitted_at = submitted_at - interval '8 days'");
    const left = results.findIndex((r) => r.statusCode === 429);
    expect((await submitIt(cookie, ids[left + 1] as string)).statusCode).toBe(200);
  });

  it("caps open drafts", async () => {
    const { cookie, id } = await register();
    const max = loadUgcRules().maxOpenDrafts;
    await db.pool.query(
      "INSERT INTO ugc_submissions (author_id, draft) SELECT $1, '{}'::jsonb FROM generate_series(1, $2)",
      [id, max],
    );
    expect((await call(cookie, "POST", "/ugc/submissions", { draft: {} })).json().error).toBe("too_many_drafts");
  });

  it("caps new drafts per day, withdrawn ones included", async () => {
    const { cookie, id } = await register();
    const perDay = loadUgcRules().draftsPerDay;
    await db.pool.query(
      "INSERT INTO ugc_submissions (author_id, draft, state) SELECT $1, '{}'::jsonb, 'withdrawn' FROM generate_series(1, $2)",
      [id, perDay],
    );
    const res = await call(cookie, "POST", "/ugc/submissions", { draft: {} });
    expect(res.json().error).toBe("too_many_drafts");
    await db.pool.query("UPDATE ugc_submissions SET created_at = created_at - interval '2 days'");
    expect((await call(cookie, "POST", "/ugc/submissions", { draft: {} })).statusCode).toBe(201);
  });

  it("refuses guests and serves the terms", async () => {
    expect((await app.inject({ method: "POST", url: "/ugc/submissions", payload: { draft: {} } })).statusCode).toBe(
      401,
    );
    const rules = (await app.inject({ method: "GET", url: "/ugc/rules" })).json();
    expect(rules.terms.version).toBe(terms);
  });
});
