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
import { diskArtStorage } from "./storage";
import { makeJpegHeader, makePng, makeWebpHeader } from "./test-images";

describe("disk art storage", () => {
  it("never turns a client value into a path", async () => {
    const storage = diskArtStorage(tmpdir());
    await expect(storage.get("../../etc/passwd")).rejects.toThrow("invalid art key");
  });
});

describe.skipIf(!hasTestDatabase)("card art uploads (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let dir: string;
  let n = 0;

  const register = async () => {
    const email = `artist${++n}@test.dev`;
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: `Художник ${n}` },
    });
    const token = String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
    return { email, cookie: `${SESSION_COOKIE}=${token}`, id: response.json().player.id as string };
  };

  const upload = (cookie: string | undefined, body: Buffer, contentType = "image/png") =>
    app.inject({
      method: "POST",
      url: "/ugc/art",
      headers: { ...(cookie ? { cookie } : {}), "content-type": contentType },
      payload: body,
    });

  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), "atlas-art-"));
    app = buildApp({ config: { ...loadConfig({}), uploadDir: dir }, pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("accepts PNG, JPEG and WebP and serves them back to the author with the real type", async () => {
    const author = await register();
    for (const [body, mime] of [
      [makePng(512, 512), "image/png"],
      [makeJpegHeader(800, 700), "image/jpeg"],
      [makeWebpHeader(300, 300), "image/webp"],
    ] as const) {
      // The client says octet-stream: the type comes from the bytes.
      const response = await upload(author.cookie, body, "application/octet-stream");
      expect(response.statusCode).toBe(201);
      const { art } = response.json();
      expect(art.mime).toBe(mime);
      const served = await app.inject({ method: "GET", url: `/ugc/art/${art.id}`, headers: { cookie: author.cookie } });
      expect(served.statusCode).toBe(200);
      expect(served.headers["content-type"]).toBe(mime);
      expect(served.headers["x-content-type-options"]).toBe("nosniff");
      expect(served.rawPayload.equals(body)).toBe(true);
    }
  });

  it("refuses a text file called .png, a too small, a too big and a stretched picture", async () => {
    const { cookie } = await register();
    expect((await upload(cookie, Buffer.from("not an image at all"))).json().error).toBe("invalid_image");
    expect((await upload(cookie, makePng(100, 100))).json().error).toBe("invalid_size");
    expect((await upload(cookie, makeWebpHeader(4000, 4000))).json().error).toBe("invalid_size");
    expect((await upload(cookie, makePng(1000, 300))).json().error).toBe("invalid_aspect");
    const tooHeavy = Buffer.concat([makePng(512, 512), Buffer.alloc(loadUgcRules().art.maxBytes)]);
    expect((await upload(cookie, tooHeavy)).statusCode).toBe(413);
  });

  it("refuses guests", async () => {
    expect((await upload(undefined, makePng(300, 300))).statusCode).toBe(401);
  });

  it("hides art of unapproved cards from other players but not from moderators", async () => {
    const author = await register();
    const { art } = (await upload(author.cookie, makePng(300, 300))).json();
    const other = await register();
    const asOther = await app.inject({ method: "GET", url: `/ugc/art/${art.id}`, headers: { cookie: other.cookie } });
    expect(asOther.statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/ugc/art/${art.id}` })).statusCode).toBe(404);

    await setRoleByEmail(db.pool, other.email, "moderator");
    const asModerator = await app.inject({
      method: "GET",
      url: `/ugc/art/${art.id}`,
      headers: { cookie: other.cookie },
    });
    expect(asModerator.statusCode).toBe(200);
    expect(asModerator.headers["cache-control"]).toBe("private, no-store");

    await db.pool.query("UPDATE ugc_art SET public = true WHERE id = $1", [art.id]);
    expect((await app.inject({ method: "GET", url: `/ugc/art/${art.id}` })).statusCode).toBe(200);
  });

  it("answers 404 for odd ids", async () => {
    for (const id of ["..%2F..%2Fetc%2Fpasswd", "abc", "00000000-0000-0000-0000-000000000000"]) {
      expect((await app.inject({ method: "GET", url: `/ugc/art/${id}` })).statusCode).toBe(404);
    }
  });

  it("limits uploads per day, also in parallel", async () => {
    const { cookie, id } = await register();
    const limit = loadUgcRules().art.uploadsPerDay;
    await db.pool.query(
      `INSERT INTO ugc_art (owner_id, mime, bytes, width, height)
       SELECT $1, 'image/png', 1, 300, 300 FROM generate_series(1, $2)`,
      [id, limit - 2],
    );
    const results = await Promise.all(Array.from({ length: 5 }, () => upload(cookie, makePng(300, 300))));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(2);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(3);
  });

  it("limits how many pictures a player keeps in total", async () => {
    const { cookie, id } = await register();
    const { maxStored } = loadUgcRules().art;
    await db.pool.query(
      `INSERT INTO ugc_art (owner_id, mime, bytes, width, height, created_at)
       SELECT $1, 'image/png', 1, 300, 300, now() - interval '30 days' FROM generate_series(1, $2)`,
      [id, maxStored],
    );
    const res = await upload(cookie, makePng(300, 300));
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe("too_many_stored");
  });
});
