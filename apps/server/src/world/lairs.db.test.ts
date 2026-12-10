import { fileURLToPath } from "node:url";
import { lairStackCap, periodBounds, planLair } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { getObjectsAround, type NearbyObject } from "./generation";
import { hasOsm2pgsql, importOsm } from "./import";
import { clearObject, getLair, lairSide, loadLairConfig } from "./lairs";
import { loadObjectsConfig } from "./objects-config";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();
const schaan = { lat: 47.1705, lng: 9.514 };
const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)("lairs (needs TEST_DATABASE_URL and osm2pgsql)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lairs: NearbyObject[] = [];
  const PERIOD = 20_430;
  const { start } = periodBounds(PERIOD, loadObjectsConfig().config.periodHours);

  beforeAll(async () => {
    db = await createTestDatabase();
    await importOsm(db.pool, db.url, fixture, true);
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    lairs = (await getObjectsAround(db.pool, schaan, 1500, PERIOD)).objects.filter((o) => o.kind === "lair");
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it("are generated among the world objects", () => {
    expect(lairs.length).toBeGreaterThan(3);
  });

  it("have a line-up fixed by the object, with creatures of the cell's terrain", async () => {
    for (const object of lairs) {
      const lair = await getLair(db.pool, object.id, start + HOUR);
      const again = await getLair(db.pool, object.id, start + HOUR);
      expect(again).toEqual(lair);
      const plan = planLair(object.id, lair?.terrain ?? "", object.level, loadLairConfig());
      expect(lair?.stacks.map((s) => s.creatureId)).toEqual(plan.map((s) => s.creatureId));
      expect(lair?.stacks).toHaveLength(Math.min(3, object.level));
    }
  });

  it("grow with time until the cap", async () => {
    const object = lairs[0] as NearbyObject;
    const early = await getLair(db.pool, object.id, start);
    const later = await getLair(db.pool, object.id, start + 4 * HOUR);
    const much = await getLair(db.pool, object.id, start + 500 * HOUR);
    expect(later?.stacks[0]?.count).toBeGreaterThan(early?.stacks[0]?.count ?? 0);
    expect(much?.stacks[0]?.count).toBe(lairStackCap(object.level, loadLairConfig()));
    // Ready to fight: the garrison as battle side B.
    expect(lairSide(later as NonNullable<typeof later>).units.map((u) => u.count)).toEqual(
      later?.stacks.map((s) => s.count),
    );
  });

  it("puts ranged creatures in the back row", async () => {
    for (const object of lairs) {
      const lair = await getLair(db.pool, object.id, start);
      for (const stack of lair?.stacks ?? []) {
        expect(stack.row).toBe(stack.creatureId === "moss-sentinel" ? "front" : "back");
      }
    }
  });

  it("vanish for the rest of the period once cleared", async () => {
    const object = lairs[1] as NearbyObject;
    expect(await clearObject(db.pool, object.id, null)).toBe(true);
    expect(await clearObject(db.pool, object.id, null)).toBe(false);
    expect((await getLair(db.pool, object.id))?.cleared).toBe(true);
    const around = (await getObjectsAround(db.pool, schaan, 1500, PERIOD)).objects;
    expect(around.map((o) => o.id)).not.toContain(object.id);
    const next = (await getObjectsAround(db.pool, schaan, 1500, PERIOD + 1)).objects;
    expect(next.filter((o) => o.kind === "lair").length).toBeGreaterThan(0);
  }, 60_000);

  it("serves a lair's garrison and hides the dev clear", async () => {
    const object = lairs[2] as NearbyObject;
    const response = await app.inject({ method: "GET", url: `/world/lairs/${object.id}` });
    expect(response.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/world/lairs/nope" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/dev/world/lairs/${object.id}/clear` })).statusCode).toBe(404);
  });
});
