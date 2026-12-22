import { createECDH, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as webpush from "web-push";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { isPushService, pushCarrier, pushKeys, type Send } from "./service";

/** What a real browser gives to the page. */
const browser = () => {
  const ecdh = createECDH("prime256v1");
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
    keys: { p256dh: ecdh.generateKeys("base64url"), auth: randomBytes(16).toString("base64url") },
  };
};

describe("addresses of push services", () => {
  it("are accepted only from the known ones", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushService(url), url).toBe(true);
    }
    for (const url of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/abc",
      "https://fcm.googleapis.com@10.0.0.1/abc",
      "https://fcm.googleapis.com.example.com/abc",
      "https://evilpush.apple.com.example/abc",
      "https://notpush.apple.com/abc",
      "https://localhost/abc",
      "https://169.254.169.254/latest",
      "nonsense",
    ]) {
      expect(isPushService(url), url).toBe(false);
    }
  });
});

describe.skipIf(!hasTestDatabase)("notes on the phone", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  const sent: Array<{ endpoint: string; body: string; headers: Record<string, unknown> }> = [];
  const logged: string[] = [];
  let status = 201;
  /** Everything but the call itself: the library signs and encrypts as it does for a real service. */
  const send: Send = async (to, body, options) => {
    if (status !== 201) throw Object.assign(new Error("refused"), { statusCode: status });
    const details = webpush.generateRequestDetails(to, body, options);
    sent.push({ endpoint: details.endpoint, body, headers: details.headers });
  };
  const note = { title: "Вулиці площі Ринок", text: "Перемога! Поле твоє.", ref: randomUUID() };

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Гравець') RETURNING id");
    const id = rows[0]?.id as string;
    const login = async () => {
      const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
      return (method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
        app.inject({ method, url, cookies, ...(payload ? { payload } : {}) }) as Promise<LightMyRequestResponse>;
    };
    return { id, login, call: await login() };
  };
  const carry = async (playerId: string) => {
    sent.length = 0;
    logged.length = 0;
    await pushCarrier(db.pool, "mailto:nobody@example.com", (m) => logged.push(m), send)(playerId, note);
    return sent.map((s) => s.endpoint);
  };

  it("keeps one key pair, however many servers start at once", async () => {
    const all = await Promise.all([1, 2, 3, 4].map(() => pushKeys(db.pool)));
    expect(new Set(all.map((k) => k.publicKey)).size).toBe(1);
    const { call } = await player();
    expect((await call("GET", "/push")).json()).toEqual({ key: all[0]?.publicKey });
    expect((await app.inject({ method: "GET", url: "/push" })).statusCode).toBe(401);
  });

  it("reaches every browser of the player and nobody else", async () => {
    const [first, second] = [await player(), await player()];
    const [phone, tablet, other] = [browser(), browser(), browser()];
    expect((await first.call("PUT", "/push/subscription", phone)).statusCode).toBe(200);
    expect((await first.call("PUT", "/push/subscription", phone)).statusCode).toBe(200);
    expect((await first.call("PUT", "/push/subscription", tablet)).statusCode).toBe(200);
    expect((await second.call("PUT", "/push/subscription", other)).statusCode).toBe(200);
    expect((await carry(first.id)).sort()).toEqual([phone.endpoint, tablet.endpoint].sort());
    expect(JSON.parse(sent[0]?.body ?? "")).toEqual(note);
    expect(sent[0]?.headers).toMatchObject({ Urgency: "high", TTL: 3600, Topic: note.ref.replaceAll("-", "") });

    // The same phone in other hands: the last one to log in gets the notes.
    await second.call("PUT", "/push/subscription", phone);
    expect(await carry(first.id)).toEqual([tablet.endpoint]);
    // Nobody switches off somebody else's browser.
    await first.call("DELETE", "/push/subscription", { endpoint: phone.endpoint });
    expect(await carry(second.id)).toHaveLength(2);
    await second.call("DELETE", "/push/subscription", { endpoint: phone.endpoint });
    expect(await carry(second.id)).toEqual([other.endpoint]);
  });

  it("falls silent after a logout", async () => {
    const { id, login, call } = await player();
    const [phone, tablet] = [browser(), browser()];
    await call("PUT", "/push/subscription", phone);
    await (await login())("PUT", "/push/subscription", tablet);
    await call("POST", "/auth/logout");
    expect(await carry(id)).toEqual([tablet.endpoint]);
  });

  it("forgets a browser that is gone, but not one whose service is only ill", async () => {
    const { id, call } = await player();
    const phone = browser();
    await call("PUT", "/push/subscription", phone);
    status = 503;
    await carry(id);
    expect(logged).toEqual(["a note did not reach fcm.googleapis.com: 503"]);
    status = 201;
    expect(await carry(id)).toEqual([phone.endpoint]);
    status = 410;
    await carry(id);
    status = 201;
    expect(await carry(id)).toEqual([]);
  });

  it("keeps a handful of browsers per player and refuses strange addresses", async () => {
    const { id, call } = await player();
    const many = Array.from({ length: 7 }, browser);
    for (const one of many) await call("PUT", "/push/subscription", one);
    expect((await carry(id)).sort()).toEqual(
      many
        .slice(2)
        .map((m) => m.endpoint)
        .sort(),
    );
    const strange = { ...browser(), endpoint: "https://10.0.0.1/hook" };
    expect((await call("PUT", "/push/subscription", strange)).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/push/subscription", payload: browser() })).statusCode).toBe(401);
  });
});
