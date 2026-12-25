import type { BuildingStatus, WalletChanges } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { listCards } from "../cards/service";
import { loadConfig } from "../config";
import { loadContent } from "../content";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { startBuilding } from "./buildings";
import { loadCastleRules } from "./config";
import { placeCastle } from "./service";

/**
 * Building, cancelling and repairing over HTTP: the status codes, bodies and wallet changes the
 * castle screen relies on. castle-routes.db.test.ts covers bad input and the other castle routes;
 * buildings.db.test.ts covers the construction rules called directly.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;

const levelCost = (building: string, level: number): WalletChanges => {
  const found = loadContent().buildings.find((b) => b.id === building);
  return { ...(found?.levels[level - 1]?.cost ?? {}) };
};

describe.skipIf(!hasTestDatabase)("castle building routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 31.0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  /**
   * A logged-in player whose castle was placed `ageDays` ago, with `build` started back then two hours
   * apart (long finished now). `rich` tops the wallet up well beyond any cost here.
   */
  const castleOwner = async (name: string, { ageDays = 2, build = [] as string[], rich = true } = {}) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id);
    lng += 0.05;
    const at = { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    const placedAt = Date.now() - ageDays * DAY;
    await placeCastle(db.pool, id, at, "grove-wardens", placedAt);
    if (rich) {
      await changeWallet(
        db.pool,
        id,
        { gold: 50_000, wood: 500, ore: 500, gems: 10, crystal: 10, mercury: 10 },
        { reason: "dev_grant" },
      );
    }
    let when = placedAt;
    for (const building of build) {
      await startBuilding(db.pool, id, building, when);
      when += 2 * HOUR;
    }
    const token = await createSession(db.pool, id);
    const call = (method: "GET" | "POST", url: string): Promise<LightMyRequestResponse> =>
      app.inject({ method, url, cookies: { [SESSION_COOKIE]: token } });
    const building = async (buildingId: string): Promise<BuildingStatus> => {
      const view = (await call("GET", "/castle/buildings")).json() as { buildings: BuildingStatus[] };
      return view.buildings.find((b) => b.id === buildingId) as BuildingStatus;
    };
    const constructions = async () =>
      (
        await db.pool.query<{ building: string; level: number }>(
          `SELECT building, level FROM castle_construction cc JOIN castles c ON c.id = cc.castle_id
           WHERE c.owner_id = $1 ORDER BY building`,
          [id],
        )
      ).rows;
    return { id, call, building, constructions };
  };

  /** Balances after minus balances before, only the resources that moved. */
  const spent = (before: Record<string, number>, after: Record<string, number>): WalletChanges => {
    const diff: Record<string, number> = {};
    for (const resource of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const delta = (before[resource] ?? 0) - (after[resource] ?? 0);
      if (delta !== 0) diff[resource] = delta;
    }
    return diff;
  };

  it("every building action needs a login and changes nothing without one", async () => {
    const { id, constructions } = await castleOwner("Анонім");
    const before = await getBalances(db.pool, id);
    for (const url of [
      "/castle/buildings/market/build",
      "/castle/buildings/market/cancel",
      "/castle/buildings/market/repair",
      "/castle/collect",
    ]) {
      const response = await app.inject({ method: "POST", url });
      expect({ url, status: response.statusCode }).toEqual({ url, status: 401 });
      expect(response.json()).toMatchObject({ error: "unauthorized" });
    }
    expect(await getBalances(db.pool, id)).toEqual(before);
    expect(await constructions()).toEqual([]);
  });

  describe("POST /castle/buildings/:id/build", () => {
    it("200 with the castle view: the level is under way and its cost is paid once, even if asked twice", async () => {
      const { id, call, constructions } = await castleOwner("Будівничий");
      const before = await getBalances(db.pool, id);

      const first = await call("POST", "/castle/buildings/market/build");
      expect(first.statusCode).toBe(200);
      const market = (first.json().buildings as BuildingStatus[]).find((b) => b.id === "market");
      expect(market).toMatchObject({ level: 0, construction: { level: 1 } });
      const { startedAt, finishesAt } = market?.construction ?? { startedAt: "", finishesAt: "" };
      expect(Date.parse(finishesAt) - Date.parse(startedAt)).toBe(60 * 60_000);

      const second = await call("POST", "/castle/buildings/market/build");
      expect(second.statusCode).toBe(200);
      expect((second.json().buildings as BuildingStatus[]).find((b) => b.id === "market")?.construction).toEqual(
        market?.construction,
      );

      expect(spent(before, await getBalances(db.pool, id))).toEqual(levelCost("market", 1));
      expect(await constructions()).toEqual([{ building: "market", level: 1 }]);
    });

    it("409 busy while another building is under way, and nothing is charged", async () => {
      const { id, call, constructions } = await castleOwner("Нетерплячий");
      expect(loadCastleRules().construction.parallel).toBe(1);
      expect((await call("POST", "/castle/buildings/market/build")).statusCode).toBe(200);
      const before = await getBalances(db.pool, id);

      const response = await call("POST", "/castle/buildings/storage/build");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "busy", message: expect.any(String) });
      expect(await getBalances(db.pool, id)).toEqual(before);
      expect(await constructions()).toEqual([{ building: "market", level: 1 }]);
    });

    it("409 requirements with what is missing, when the town hall is too low", async () => {
      const { id, call, building, constructions } = await castleOwner("Квапливий", { build: ["market"] });
      expect(await building("market")).toMatchObject({
        level: 1,
        problem: "requirements",
        missing: { "town-hall": 2 },
      });
      const before = await getBalances(db.pool, id);
      const rows = await constructions();

      const response = await call("POST", "/castle/buildings/market/build");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: "requirements",
        message: expect.any(String),
        missing: { "town-hall": 2 },
      });
      expect(await getBalances(db.pool, id)).toEqual(before);
      expect(await constructions()).toEqual(rows);
    });

    it("409 max_level at the top level", async () => {
      const { call, building } = await castleOwner("Довершений", {
        build: ["town-hall", "infirmary", "infirmary"],
      });
      expect(await building("infirmary")).toMatchObject({ level: 2, maxLevel: 2, next: null });

      const response = await call("POST", "/castle/buildings/infirmary/build");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "max_level" });
    });

    it("404 unknown_building for another faction's building or one that does not exist", async () => {
      const { id, call, constructions } = await castleOwner("Чужинець");
      const before = await getBalances(db.pool, id);
      for (const buildingId of ["iron-workshop-1", "no-such-building"]) {
        const response = await call("POST", `/castle/buildings/${buildingId}/build`);
        expect({ buildingId, status: response.statusCode }).toEqual({ buildingId, status: 404 });
        expect(response.json()).toMatchObject({ error: "unknown_building" });
      }
      expect(await getBalances(db.pool, id)).toEqual(before);
      expect(await constructions()).toEqual([]);
    });

    it("409 insufficient_resources with exactly what is missing; the wallet and castle stay as they were", async () => {
      const { id, call, constructions } = await castleOwner("Бідняк", { rich: false });
      const before: Record<string, number> = await getBalances(db.pool, id);
      const cost = levelCost("market", 1);
      const missing = Object.fromEntries(
        Object.entries(cost)
          .map(([resource, amount]) => [resource, (amount ?? 0) - (before[resource] ?? 0)] as const)
          .filter(([, short]) => short > 0),
      );
      expect(Object.keys(missing).length).toBeGreaterThan(0);

      const response = await call("POST", "/castle/buildings/market/build");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ error: "insufficient_resources", message: expect.any(String), missing });
      expect(await getBalances(db.pool, id)).toEqual(before);
      expect(await constructions()).toEqual([]);
    });
  });

  describe("POST /castle/buildings/:id/cancel", () => {
    it("200 with the refund share back in the wallet and the building free again; a second cancel is 409", async () => {
      const { id, call, building, constructions } = await castleOwner("Передумав");
      const before = await getBalances(db.pool, id);
      expect((await call("POST", "/castle/buildings/infirmary/build")).statusCode).toBe(200);

      const response = await call("POST", "/castle/buildings/infirmary/cancel");
      expect(response.statusCode).toBe(200);
      const share = loadCastleRules().construction.cancelRefundShare;
      const refund = Object.fromEntries(
        Object.entries(levelCost("infirmary", 1))
          .map(([resource, amount]) => [resource, Math.floor((amount ?? 0) * share)] as const)
          .filter(([, back]) => back > 0),
      );
      expect(response.json().refund).toEqual(refund);
      const lost = Object.fromEntries(
        Object.entries(levelCost("infirmary", 1)).map(([resource, amount]) => [
          resource,
          (amount ?? 0) - (refund[resource] ?? 0),
        ]),
      );
      expect(spent(before, await getBalances(db.pool, id))).toEqual(lost);
      expect((response.json().castle.buildings as BuildingStatus[]).find((b) => b.id === "infirmary")).toMatchObject({
        level: 0,
        construction: null,
        problem: null,
      });
      expect(await building("infirmary")).toMatchObject({ construction: null });
      expect(await constructions()).toEqual([]);

      const afterCancel = await getBalances(db.pool, id);
      const again = await call("POST", "/castle/buildings/infirmary/cancel");
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ error: "not_building" });
      expect(await getBalances(db.pool, id)).toEqual(afterCancel);
    });

    it("409 not_building for a building that is standing, not under way, or not in the castle at all", async () => {
      const { id, call } = await castleOwner("Скасовувач", { build: ["market"] });
      const before = await getBalances(db.pool, id);
      for (const buildingId of ["market", "town-hall", "storage", "no-such-building"]) {
        const response = await call("POST", `/castle/buildings/${buildingId}/cancel`);
        expect({ buildingId, status: response.statusCode }).toEqual({ buildingId, status: 409 });
        expect(response.json()).toMatchObject({ error: "not_building" });
      }
      expect(await getBalances(db.pool, id)).toEqual(before);
    });

    it("a finished construction cannot be cancelled: the level stays and nothing is refunded", async () => {
      const { id, call, building } = await castleOwner("Запізнився", { build: ["storage"] });
      const before = await getBalances(db.pool, id);
      const response = await call("POST", "/castle/buildings/storage/cancel");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "not_building" });
      expect(await building("storage")).toMatchObject({ level: 1, construction: null });
      expect(await getBalances(db.pool, id)).toEqual(before);
    });
  });

  describe("POST /castle/buildings/:id/repair", () => {
    const damage = (playerId: string, buildings: string[]) =>
      db.pool.query("UPDATE castles SET damaged = $2 WHERE owner_id = $1", [playerId, JSON.stringify(buildings)]);

    it("409 not_damaged for a building that is fine, and nothing is charged", async () => {
      const { id, call } = await castleOwner("Дбайливий", { build: ["market"] });
      const before = await getBalances(db.pool, id);
      for (const buildingId of ["market", "town-hall", "no-such-building"]) {
        const response = await call("POST", `/castle/buildings/${buildingId}/repair`);
        expect({ buildingId, status: response.statusCode }).toEqual({ buildingId, status: 409 });
        expect(response.json()).toMatchObject({ error: "not_damaged" });
      }
      expect(await getBalances(db.pool, id)).toEqual(before);
    });

    it("200: pays the repair cost the castle view showed and the building is no longer damaged; once only", async () => {
      const { id, call, building } = await castleOwner("Ремонтник", { build: ["infirmary", "market"] });
      await damage(id, ["infirmary", "market"]);
      const shown = await building("infirmary");
      // 5 ore × 0.3 = 1.5: a share that is not a whole unit is rounded up.
      const share = loadCastleRules().siege.consequences.repairShare;
      const expected = Object.fromEntries(
        Object.entries(levelCost("infirmary", 1)).map(([resource, amount]) => [
          resource,
          Math.ceil((amount ?? 0) * share),
        ]),
      );
      expect(expected.ore).toBe(2);
      expect(shown).toMatchObject({ damaged: true, repairCost: expected });
      const before = await getBalances(db.pool, id);

      const response = await call("POST", "/castle/buildings/infirmary/repair");
      expect(response.statusCode).toBe(200);
      const view = response.json() as { buildings: BuildingStatus[] };
      const infirmary = view.buildings.find((b) => b.id === "infirmary") as BuildingStatus;
      expect(infirmary.damaged).toBeUndefined();
      expect(infirmary.repairCost).toBeUndefined();
      expect(infirmary.level).toBe(1);
      // The other damaged building stays damaged.
      expect(view.buildings.find((b) => b.id === "market")).toMatchObject({ damaged: true });
      expect(spent(before, await getBalances(db.pool, id))).toEqual(expected);

      const afterRepair = await getBalances(db.pool, id);
      const again = await call("POST", "/castle/buildings/infirmary/repair");
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ error: "not_damaged" });
      expect(await getBalances(db.pool, id)).toEqual(afterRepair);
    });

    it("409 insufficient_resources with what is missing; the building stays damaged", async () => {
      const { id, call, building } = await castleOwner("Розорений", { build: ["market"] });
      await damage(id, ["market"]);
      const balances = await getBalances(db.pool, id);
      // Spend everything so the repair cannot be paid.
      const drain = Object.fromEntries(
        Object.entries(balances)
          .filter(([, amount]) => amount > 0)
          .map(([resource, amount]) => [resource, -amount]),
      );
      await changeWallet(db.pool, id, drain, { reason: "dev_grant" });
      const { repairCost } = await building("market");

      const response = await call("POST", "/castle/buildings/market/repair");
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: "insufficient_resources",
        message: expect.any(String),
        missing: repairCost,
      });
      expect(await building("market")).toMatchObject({ damaged: true, repairCost });
    });
  });

  it("POST /castle/collect right after a collect moves nothing more than a stray unit into the wallet", async () => {
    const { id, call } = await castleOwner("Жадібний", { rich: false });
    const first = await call("POST", "/castle/collect");
    expect(first.statusCode).toBe(200);
    const afterFirst = await getBalances(db.pool, id);

    const second = await call("POST", "/castle/collect");
    expect(second.statusCode).toBe(200);
    const { collected } = second.json() as { collected: Record<string, number> };
    // Income keeps trickling in: in the moment between the two calls it is at most the one unit whose
    // fraction the first collect left behind, never the day's income again.
    expect(Object.values(collected).every((amount) => amount <= 1)).toBe(true);
    const afterSecond = await getBalances(db.pool, id);
    expect(spent(afterSecond, afterFirst)).toEqual(
      Object.fromEntries(Object.entries(collected).filter(([, a]) => a > 0)),
    );
  });
});
