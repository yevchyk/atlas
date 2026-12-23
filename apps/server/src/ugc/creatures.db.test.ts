import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoPlay, createBattle, unitFromCreature, verifyReplay } from "@atlas/battle";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { setRoleByEmail } from "../auth/roles";
import { SESSION_COOKIE } from "../auth/sessions";
import { loadBattleConfig } from "../battles/config";
import { loadConfig } from "../config";
import { loadContent } from "../content";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadUgcRules } from "./config";
import {
  clearPlayerCreatures,
  listPlayerCreatures,
  playerCreatureId,
  playerLairEntries,
  refreshPlayerCreatures,
  SET_STATUS_SQL,
} from "./creatures";
import { makePng, sampleDraft } from "./test-images";

describe.skipIf(!hasTestDatabase)("approved player cards in the game (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let dir: string;
  let moderator: string;
  let n = 0;

  const register = async () => {
    const email = `c${++n}@test.dev`;
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: `Автор ${n}` },
    });
    const cookie = `${SESSION_COOKIE}=${String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1]}`;
    return { email, cookie, id: response.json().player.id as string };
  };

  const post = (cookie: string, url: string, payload: Record<string, unknown> = {}) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });

  const submitCard = async (cookie: string) => {
    const art = await app.inject({
      method: "POST",
      url: "/ugc/art",
      headers: { cookie, "content-type": "image/png" },
      payload: makePng(300, 300),
    });
    const artId = art.json().art.id as string;
    const created = await post(cookie, "/ugc/submissions", { draft: sampleDraft, artId });
    const id = created.json().submission.id as string;
    await post(cookie, `/ugc/submissions/${id}/submit`, { acceptTerms: loadUgcRules().terms.version });
    return { id, artId };
  };

  beforeAll(async () => {
    clearPlayerCreatures();
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-crt-"));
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

  it("turns an approved card into a creature with its author, gives the author a card and makes the art public", async () => {
    const author = await register();
    const { id, artId } = await submitCard(author.cookie);
    expect((await post(moderator, `/moderation/submissions/${id}/approve`)).statusCode).toBe(200);

    const creatureId = playerCreatureId(id);
    const creature = loadContent().creatureById.get(creatureId);
    expect(creature).toMatchObject({ name: sampleDraft.name, source: "community", author: "Автор 2" });
    expect(creature?.art.url).toBe(`/api/ugc/art/${artId}`);

    const cards = await app.inject({ method: "GET", url: "/cards", headers: { cookie: author.cookie } });
    expect(cards.json().cards.map((c: { creatureId: string }) => c.creatureId)).toContain(creatureId);

    expect((await app.inject({ method: "GET", url: `/ugc/art/${artId}` })).statusCode).toBe(200);

    const listed = (await app.inject({ method: "GET", url: "/creatures/player" })).json().creatures;
    expect(listed).toEqual([expect.objectContaining({ id: creatureId, author: "Автор 2", status: "active" })]);
  });

  it("keeps a rejected card out of the game", async () => {
    const author = await register();
    const { id } = await submitCard(author.cookie);
    await post(moderator, `/moderation/submissions/${id}/reject`, { reason: "Не підходить." });
    expect(loadContent().creatureById.has(playerCreatureId(id))).toBe(false);
    const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM player_cards WHERE player_id = $1", [
      author.id,
    ]);
    expect(rows[0].n).toBe(0);
  });

  it("fights deterministically: the same seed gives the same battle and the replay matches", async () => {
    const creature = listPlayerCreatures()[0]?.creature;
    if (!creature) throw new Error("no player creature");
    const content = loadContent();
    const enemy = content.creatureById.get("cog-gunner");
    if (!enemy) throw new Error("no cog-gunner");
    const input = {
      sides: {
        a: { name: "A", units: [unitFromCreature(creature, { id: "a1", count: 5, row: "front" as const, slot: 0 })] },
        b: { name: "B", units: [unitFromCreature(enemy, { id: "b1", count: 5, row: "front" as const, slot: 0 })] },
      },
    };
    const run = () =>
      autoPlay(createBattle(input, 42, loadBattleConfig().rules, content.abilities), {
        a: "aggressive",
        b: "aggressive",
      });
    const first = run();
    expect(first.result).not.toBeNull();
    expect(JSON.stringify(run().log)).toBe(JSON.stringify(first.log));
    expect(verifyReplay(first)).toBe(true);
  });

  it("joins lair pools only from the next period and only while active at the period start", async () => {
    const [player] = listPlayerCreatures();
    if (!player) throw new Error("no player creature");
    const id = player.creature.id;
    expect(playerLairEntries(player.approvedAt - 1, 5)).toEqual([]);
    expect(playerLairEntries(player.approvedAt + 1, 5).map((e) => e.creature)).toEqual([id]);

    // Hidden now: the period that already started keeps the card, later periods do not.
    const before = Date.now() - 1;
    await db.pool.query(SET_STATUS_SQL, [id, "hidden"]);
    await refreshPlayerCreatures(db.pool);
    expect(playerLairEntries(before, 5).map((e) => e.creature)).toEqual([id]);
    expect(playerLairEntries(Date.now() + 1000, 5)).toEqual([]);

    await db.pool.query(SET_STATUS_SQL, [id, "active"]);
    await refreshPlayerCreatures(db.pool);
    expect(playerLairEntries(Date.now() + 1000, 5).map((e) => e.creature)).toEqual([id]);
  });
});
