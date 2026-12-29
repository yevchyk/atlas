import { fileURLToPath } from "node:url";
import { offsetMeters, periodBounds, periodOf } from "@atlas/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditWallet, getBalances, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { productivePeriod } from "../test/outpost-spots";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { loadObjectsConfig } from "../world/objects-config";
import { collectOutpost, placeOutpost } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const schaan = { lat: 47.1705, lng: 9.514 };
const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "collecting one outpost in parallel (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    const { config: catalogue } = loadObjectsConfig();
    // Objects are redrawn every period: use one where both spots produce (set in beforeAll).
    let T0 = periodBounds(periodOf(Date.now(), catalogue.periodHours), catalogue.periodHours).start + HOUR;
    let LATER = T0 + 2 * HOUR;

    const newOutpost = async (name: string, spot: { lat: number; lng: number }) => {
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const player = rows[0]?.id ?? "";
      await savePlayerCell(db.pool, player, spot, "gps");
      const outpost = await placeOutpost(db.pool, player, spot, T0);
      return { player, outpost: outpost.id };
    };
    const collectMany = (target: { player: string; outpost: string }, times: number) =>
      Promise.allSettled(
        Array.from({ length: times }, () => collectOutpost(db.pool, target.player, target.outpost, LATER)),
      );

    let few: { player: string; outpost: string };
    let many: { player: string; outpost: string };

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      const period = await productivePeriod(
        db.pool,
        [schaan, offsetMeters(schaan, 1200, 270)],
        periodOf(Date.now(), catalogue.periodHours),
      );
      T0 = periodBounds(period, catalogue.periodHours).start + HOUR;
      LATER = T0 + 2 * HOUR;
      few = await newOutpost("Кілька дотиків", schaan);
      many = await newOutpost("Багато дотиків", offsetMeters(schaan, 1200, 270));
    }, 180_000);

    afterAll(async () => {
      await db?.drop();
    });

    it("pays once when a few requests arrive together", async () => {
      const results = await collectMany(few, 5);
      expect(results.map((r) => r.status)).toEqual(Array(5).fill("fulfilled"));
      const paid = results
        .map((r) => (r.status === "fulfilled" ? r.value.collected : {}))
        .filter((collected) => Object.keys(collected).length > 0);
      expect(paid).toHaveLength(1);
      expect(await getBalances(db.pool, few.player)).toMatchObject(paid[0] as object);
      const entries = (await getLedger(db.pool, few.player)).filter((entry) => entry.reason === "outpost_collect");
      expect(entries).toHaveLength(Object.keys(paid[0] as object).length);
      expect(await auditWallet(db.pool, few.player)).toEqual([]);
    }, 60_000);

    // Known bug: collectOutpost reads the world through the pool while its transaction already holds a
    // connection. With as many requests as the pool has connections (10), everyone waits for one more
    // connection forever, and so does every other request to the server.
    // When it is fixed, this test starts to "fail": change `it.fails` to `it`.
    it.fails("does not use up the connection pool when many requests arrive together", async () => {
      const work = collectMany(many, 20);
      let timer: NodeJS.Timeout | undefined;
      const stuck = new Promise<"stuck">((resolve) => {
        timer = setTimeout(() => resolve("stuck"), 5_000);
      });
      const outcome = await Promise.race([work.then(() => "done" as const), stuck]);
      clearTimeout(timer);
      if (outcome === "stuck") await freeConnections(work);
      expect(outcome).toBe("done");
    }, 60_000);

    /** Kills this database's connections until the stuck requests give up, so the test can clean up. */
    async function freeConnections(work: Promise<unknown>) {
      const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
      await admin.connect();
      let finished = false;
      const end = work.then(() => {
        finished = true;
      });
      while (!finished) {
        await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [
          new URL(db.url).pathname.slice(1),
        ]);
        await Promise.race([end, new Promise((resolve) => setTimeout(resolve, 200))]);
      }
      await admin.end();
    }
  },
);
