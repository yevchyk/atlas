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
import { clearPlayerCreatures, listPlayerCreatures, playerCreatureId } from "./creatures";
import { makePng, sampleDraft } from "./test-images";

describe.skipIf(!hasTestDatabase)("complaints about player cards (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let dir: string;
  let moderator: string;
  let n = 0;
  const hideAfter = loadUgcRules().reports.hideAfter;

  const register = async () => {
    const email = `r${++n}@test.dev`;
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: `Гравець ${n}` },
    });
    return {
      email,
      cookie: `${SESSION_COOKIE}=${String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1]}`,
    };
  };

  const post = (cookie: string, url: string, payload: Record<string, unknown> = {}) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });

  /** An approved card by a new author. Returns the creature id and the author's cookie. */
  const approvedCard = async () => {
    const author = await register();
    const art = await app.inject({
      method: "POST",
      url: "/ugc/art",
      headers: { cookie: author.cookie, "content-type": "image/png" },
      payload: makePng(300, 300),
    });
    const created = await post(author.cookie, "/ugc/submissions", { draft: sampleDraft, artId: art.json().art.id });
    const id = created.json().submission.id as string;
    await post(author.cookie, `/ugc/submissions/${id}/submit`, { acceptTerms: loadUgcRules().terms.version });
    await post(moderator, `/moderation/submissions/${id}/approve`);
    return { creatureId: playerCreatureId(id), author: author.cookie };
  };

  const status = (creatureId: string) => listPlayerCreatures().find((p) => p.creature.id === creatureId)?.status;

  beforeAll(async () => {
    clearPlayerCreatures();
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-rep-"));
    app = buildApp({ config: { ...loadConfig({}), uploadDir: dir }, pool: db.pool });
    const mod = await register();
    await setRoleByEmail(db.pool, mod.email, "moderator");
    moderator = mod.cookie;
  });

  afterAll(async () => {
    clearPlayerCreatures();
    await app?.close();
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("hides a card after enough different players complain, and counts one complaint per player", async () => {
    const { creatureId } = await approvedCard();
    const first = await register();
    expect((await post(first.cookie, `/ugc/cards/${creatureId}/report`, { reason: "stolen-art" })).statusCode).toBe(
      201,
    );
    expect((await post(first.cookie, `/ugc/cards/${creatureId}/report`, { reason: "offensive" })).statusCode).toBe(409);
    expect(status(creatureId)).toBe("active");

    for (let i = 1; i < hideAfter; i++) {
      const other = await register();
      await post(other.cookie, `/ugc/cards/${creatureId}/report`, { reason: "offensive", text: "Образливо" });
    }
    expect(status(creatureId)).toBe("hidden");

    const queue = (
      await app.inject({ method: "GET", url: "/moderation/reports", headers: { cookie: moderator } })
    ).json();
    const reported = queue.cards.find((c: { creature: { id: string } }) => c.creature.id === creatureId);
    expect(reported.status).toBe("hidden");
    expect(reported.reports).toHaveLength(hideAfter);
  });

  it("brings the card back or removes it on the moderator's decision", async () => {
    const kept = await approvedCard();
    const removed = await approvedCard();
    for (let i = 0; i < hideAfter; i++) {
      const player = await register();
      await post(player.cookie, `/ugc/cards/${kept.creatureId}/report`, { reason: "other" });
      await post(player.cookie, `/ugc/cards/${removed.creatureId}/report`, { reason: "adult" });
    }
    expect((await post(moderator, `/moderation/cards/${kept.creatureId}/keep`)).statusCode).toBe(200);
    expect((await post(moderator, `/moderation/cards/${removed.creatureId}/remove`)).statusCode).toBe(200);
    expect(status(kept.creatureId)).toBe("active");
    expect(status(removed.creatureId)).toBe("removed");

    const queue = (
      await app.inject({ method: "GET", url: "/moderation/reports", headers: { cookie: moderator } })
    ).json();
    expect(queue.cards.map((c: { creature: { id: string } }) => c.creature.id)).not.toContain(kept.creatureId);

    // A removed card cannot be reported any more; players keep the cards they own.
    const late = await register();
    expect((await post(late.cookie, `/ugc/cards/${removed.creatureId}/report`, { reason: "other" })).statusCode).toBe(
      404,
    );
  });

  it("does not let authors report their own card or players moderate", async () => {
    const { creatureId, author } = await approvedCard();
    expect((await post(author, `/ugc/cards/${creatureId}/report`, { reason: "other" })).json().error).toBe("own_card");
    expect((await post(author, `/moderation/cards/${creatureId}/remove`)).statusCode).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: "/moderation/reports", headers: { cookie: author } })).statusCode,
    ).toBe(403);
  });

  it("limits complaints per day, also when sent in parallel", async () => {
    const reporter = await register();
    const perDay = loadUgcRules().reports.perDay;
    const cards = [];
    for (let i = 0; i < perDay + 3; i++) cards.push((await approvedCard()).creatureId);
    const results = await Promise.all(
      cards.map((creatureId) => post(reporter.cookie, `/ugc/cards/${creatureId}/report`, { reason: "other" })),
    );
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(perDay);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(3);
  });
});
