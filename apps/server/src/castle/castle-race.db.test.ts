import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSiege } from "../battles/service";
import { getSquad, listCards } from "../cards/service";
import { auditWallet, changeWallet, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { runTogether } from "../test/run-together";
import { getCastleBuildings } from "./buildings";
import { loadCastleRules } from "./config";
import { setGarrison } from "./garrison";
import { getCastle, placeCastle } from "./service";

/** The error codes of the refused calls. */
const refusals = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code] : []));

describe.skipIf(!hasTestDatabase)("castle requests in parallel (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  const rules = loadCastleRules();

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const newPlayer = async (name: string, at: { lat: number; lng: number }) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id);
    await savePlayerCell(db.pool, id, at, "gps");
    return id;
  };

  it("places one castle with one set of starting buildings when the request is sent five times", async () => {
    const at = { lat: 50.1, lng: 30.5 };
    const player = await newPlayer("Засновник", at);
    const results = await runTogether(
      db,
      "castles",
      Array.from({ length: 5 }, () => () => placeCastle(db.pool, player, at, "grove-wardens")),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // The later ones may be stopped by the distance rule first: the player's own new castle stands there.
    for (const code of refusals(results)) expect(["castle_exists", "too_close"]).toContain(code);
    expect(await getCastle(db.pool, player)).not.toBeNull();
    expect((await getCastleBuildings(db.pool, player)).levels).toEqual(rules.startingBuildings);
  });

  it("keeps the distance between castles when neighbours place theirs at the same moment", async () => {
    const at = { lat: 50.2, lng: 30.5 };
    const players = [];
    for (const name of ["Сусід 1", "Сусід 2", "Сусід 3"]) players.push(await newPlayer(name, at));
    const results = await runTogether(
      db,
      "castles",
      players.map((player) => () => placeCastle(db.pool, player, at, "iron-guild")),
    );
    expect(refusals(results)).toEqual(Array(2).fill("too_close"));
  });

  it("lets one attacker in when three besiege a castle together, and only that one pays", async () => {
    const at = { lat: 50.3, lng: 30.5 };
    const castle = await placeCastle(db.pool, await newPlayer("Оборонець", at), at, "iron-guild");
    const attackers: string[] = [];
    for (const name of ["Нападник 1", "Нападник 2", "Нападник 3"]) {
      const attacker = await newPlayer(name, castle);
      await changeWallet(db.pool, attacker, { gold: 100_000, wood: 1000, ore: 1000 }, { reason: "dev_grant" });
      attackers.push(attacker);
    }
    const results = await runTogether(
      db,
      "wallet_operations",
      attackers.map((attacker) => () => startSiege(db.pool, attacker, castle.id)),
    );
    expect(refusals(results)).toEqual(Array(2).fill("under_siege"));
    for (const [i, attacker] of attackers.entries()) {
      const started = results[i]?.status === "fulfilled";
      const paid = (await getLedger(db.pool, attacker)).filter((entry) => entry.reason === "siege");
      expect(paid.length > 0).toBe(started);
      const fighting = (await listCards(db.pool, attacker)).filter((card) => card.battleId !== null);
      expect(fighting.length > 0).toBe(started);
      expect(await auditWallet(db.pool, attacker)).toEqual([]);
    }
  });

  it("starts both sieges when two neighbours besiege each other at the same moment (no deadlock)", async () => {
    // A siege locks the cards of both players (the squad, then the garrison). Held at the card write, each
    // start already holds its own side, so without one lock order the two wait for each other.
    const neighbour = async (name: string, at: { lat: number; lng: number }) => {
      const player = await newPlayer(name, at);
      const castle = await placeCastle(db.pool, player, at, "iron-guild");
      await changeWallet(db.pool, player, { gold: 100_000, wood: 1000, ore: 1000 }, { reason: "dev_grant" });
      const [guard] = (await getSquad(db.pool, player)).slots;
      await setGarrison(db.pool, player, [{ cardId: guard?.cardId ?? "", row: "front", slot: 0 }]);
      return { player, castle };
    };
    const { player: first, castle: firstCastle } = await neighbour("Суперник 1", { lat: 50.4, lng: 30.5 });
    const { player: second, castle: secondCastle } = await neighbour("Суперник 2", { lat: 50.4, lng: 30.509 });
    // Each stands at the other's castle.
    await savePlayerCell(db.pool, first, secondCastle, "gps");
    await savePlayerCell(db.pool, second, firstCastle, "gps");
    const results = await runTogether(db, "player_cards", [
      () => startSiege(db.pool, first, secondCastle.id),
      () => startSiege(db.pool, second, firstCastle.id),
    ]);
    expect(results.map((r) => (r.status === "rejected" ? (r.reason as Error).message : r.status))).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
  });
});
