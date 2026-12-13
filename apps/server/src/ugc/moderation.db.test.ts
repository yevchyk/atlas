import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { setRoleByEmail } from "../auth/roles";
import { SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadUgcRules } from "./config";
import { makePng, sampleDraft } from "./test-images";

describe.skipIf(!hasTestDatabase)("moderation (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let dir: string;
  let n = 0;

  const register = async (role?: "moderator" | "admin") => {
    const email = `m${++n}@test.dev`;
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: `Гравець ${n}` },
    });
    if (role) await setRoleByEmail(db.pool, email, role);
    return `${SESSION_COOKIE}=${String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1]}`;
  };

  const post = (cookie: string, url: string, payload: Record<string, unknown> = {}) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });

  /** A card waiting for review, sent by `cookie`. */
  const pending = async (cookie: string, lore = sampleDraft.lore) => {
    const art = await app.inject({
      method: "POST",
      url: "/ugc/art",
      headers: { cookie, "content-type": "image/png" },
      payload: makePng(300, 300),
    });
    const created = await post(cookie, "/ugc/submissions", {
      draft: { ...sampleDraft, lore },
      artId: art.json().art.id,
    });
    const id = created.json().submission.id as string;
    const sent = await post(cookie, `/ugc/submissions/${id}/submit`, { acceptTerms: loadUgcRules().terms.version });
    expect(sent.json().submission.state).toBe("pending_review");
    return id;
  };

  const queue = async (cookie: string) =>
    (await app.inject({ method: "GET", url: "/moderation/queue", headers: { cookie } })).json().queue as {
      id: string;
      filterFlags: string[];
      authorName: string;
      art: { url: string };
    }[];

  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-mod-"));
    app = buildApp({ config: { ...loadConfig({}), uploadDir: dir }, pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("is closed to players", async () => {
    const player = await register();
    expect(
      (await app.inject({ method: "GET", url: "/moderation/queue", headers: { cookie: player } })).statusCode,
    ).toBe(403);
    const id = await pending(await register());
    expect((await post(player, `/moderation/submissions/${id}/approve`)).statusCode).toBe(403);
  });

  it("shows the queue oldest first with filter flags, art and author", async () => {
    const moderator = await register("moderator");
    const author = await register();
    const first = await pending(author, "Пам'ятає Мазепу й стереже Батурин від ворогів.");
    const second = await pending(author);
    const items = await queue(moderator);
    const ids = items.map((i) => i.id);
    expect(ids.indexOf(first)).toBeLessThan(ids.indexOf(second));
    const item = items.find((i) => i.id === first);
    expect(item?.filterFlags).toEqual(["Історична постать: перевірити, чи шанобливо"]);
    expect(item?.authorName).toMatch(/^Гравець/);
    // The moderator can open the unapproved art.
    const art = await app.inject({
      method: "GET",
      url: (item?.art.url ?? "").replace("/api", ""),
      headers: { cookie: moderator },
    });
    expect(art.statusCode).toBe(200);
  });

  it("approves with edits, logs the decision and takes the card out of the queue", async () => {
    const moderator = await register("moderator");
    const author = await register();
    const id = await pending(author);
    const approved = await post(moderator, `/moderation/submissions/${id}/approve`, { name: "Рак-вартовий Дністра" });
    expect(approved.statusCode).toBe(200);

    const mine = (
      await app.inject({ method: "GET", url: "/ugc/submissions/mine", headers: { cookie: author } })
    ).json();
    expect(mine.submissions[0]).toMatchObject({ id, state: "approved", draft: { name: "Рак-вартовий Дністра" } });
    expect((await queue(moderator)).map((i) => i.id)).not.toContain(id);

    const log = (
      await app.inject({ method: "GET", url: `/moderation/submissions/${id}/log`, headers: { cookie: moderator } })
    ).json().log;
    expect(log).toEqual([
      expect.objectContaining({ action: "approve", edits: { name: [sampleDraft.name, "Рак-вартовий Дністра"] } }),
    ]);
  });

  it("rejects with a reason the author sees, and needs one", async () => {
    const moderator = await register("admin");
    const author = await register();
    const id = await pending(author);
    expect((await post(moderator, `/moderation/submissions/${id}/reject`, {})).statusCode).toBe(400);
    expect(
      (await post(moderator, `/moderation/submissions/${id}/reject`, { reason: "Арт чужий, є в інтернеті." }))
        .statusCode,
    ).toBe(200);
    const mine = (
      await app.inject({ method: "GET", url: "/ugc/submissions/mine", headers: { cookie: author } })
    ).json();
    expect(mine.submissions[0]).toMatchObject({ state: "rejected", reason: "Арт чужий, є в інтернеті." });
    expect((await post(moderator, `/moderation/submissions/${id}/approve`)).statusCode).toBe(409);
  });

  it("refuses edits that break the rules", async () => {
    const moderator = await register("moderator");
    const id = await pending(await register());
    const response = await post(moderator, `/moderation/submissions/${id}/approve`, { name: "" });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("invalid_edit");
  });

  it("does not let moderators decide on their own cards", async () => {
    const moderator = await register("moderator");
    const id = await pending(moderator);
    expect((await post(moderator, `/moderation/submissions/${id}/approve`)).statusCode).toBe(403);
  });

  it("gives one decision when two moderators click at once", async () => {
    const a = await register("moderator");
    const b = await register("moderator");
    const id = await pending(await register());
    const results = await Promise.all([
      post(a, `/moderation/submissions/${id}/approve`),
      post(b, `/moderation/submissions/${id}/reject`, { reason: "Не підходить." }),
      post(a, `/moderation/submissions/${id}/approve`),
    ]);
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(2);
    const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM moderation_actions WHERE submission_id = $1", [
      id,
    ]);
    expect(rows[0].n).toBe(1);
  });
});
