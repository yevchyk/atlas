import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadContent } from "../content";
import { changeWallet } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import {
  clearPlayerCreatures,
  creatureFromDraft,
  playerCreatureInfo,
  playerRecruitRates,
  refreshPlayerCreatures,
  SET_STATUS_SQL,
} from "../ugc/creatures";
import { sampleDraft } from "../ugc/test-images";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { BuildingError, getCastleBuildings, recruitCard, startBuilding } from "./buildings";
import { placeCastle } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();
const spots = [
  { lat: 47.1705, lng: 9.514 },
  { lat: 47.1393, lng: 9.5228 },
  { lat: 47.2108, lng: 9.5205 },
  { lat: 47.0712, lng: 9.5263 },
];
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "player cards in castle recruiting (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let next = 0;
    const T0 = Date.UTC(2026, 11, 1);
    let grove: string;
    let iron: string;
    let author: string;

    const castleOwner = async (name: string) => {
      const at = spots[next++];
      if (!at) throw new Error("out of castle spots");
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const id = rows[0]?.id ?? "";
      await savePlayerCell(db.pool, id, at, "gps");
      await placeCastle(db.pool, id, at, "grove-wardens", T0);
      await changeWallet(db.pool, id, { gold: 50_000, wood: 500, ore: 500, crystal: 20 }, { reason: "dev_grant" });
      await startBuilding(db.pool, id, "grove-dwelling-1", T0);
      return id;
    };

    const playerCard = async (faction: string, name: string) => {
      const { rows } = await db.pool.query<{ id: string }>(
        "INSERT INTO ugc_submissions (author_id, state, draft, submitted_at) VALUES ($1, 'approved', $2, now()) RETURNING id",
        [author, { ...sampleDraft, faction, name }],
      );
      const creature = creatureFromDraft(rows[0]?.id as string, { ...sampleDraft, faction, name }, "Оксана", null);
      await db.pool.query(
        "INSERT INTO ugc_creatures (id, submission_id, author_id, creature, approved_at) VALUES ($1, $2, $3, $4, $5)",
        [creature.id, rows[0]?.id, author, creature, new Date(T0)],
      );
      return creature.id;
    };

    beforeAll(async () => {
      clearPlayerCreatures();
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Оксана') RETURNING id");
      author = rows[0]?.id ?? "";
      grove = await playerCard("grove-wardens", "Дністровий рак");
      iron = await playerCard("iron-guild", "Іскровий голуб");
      await refreshPlayerCreatures(db.pool);
    }, 120_000);

    afterAll(async () => {
      clearPlayerCreatures();
      await db?.drop();
    });

    it("offers active player cards of the castle's faction, with the author, growing lazily", async () => {
      const player = await castleOwner("Вербувальник");
      const later = T0 + 2 * WEEK;
      const offers = (await getCastleBuildings(db.pool, player, later)).recruits;
      const offer = offers.find((o) => o.creature === grove);
      expect(offer).toMatchObject({ name: "Дністровий рак", author: "Оксана", available: 1 });
      expect(offers.map((o) => o.creature)).not.toContain(iron);

      const { card } = await recruitCard(db.pool, player, grove, later);
      expect(card.creatureId).toBe(grove);
      await expect(recruitCard(db.pool, player, iron, later)).rejects.toMatchObject({ code: "not_recruitable" });
    }, 60_000);

    it("stops recruiting a hidden card", async () => {
      const player = await castleOwner("Обережний");
      await db.pool.query(SET_STATUS_SQL, [grove, "hidden"]);
      await refreshPlayerCreatures(db.pool);
      const promise = recruitCard(db.pool, player, grove, T0 + 4 * WEEK);
      await expect(promise).rejects.toBeInstanceOf(BuildingError);
      await expect(promise).rejects.toMatchObject({ code: "not_recruitable" });
      await db.pool.query(SET_STATUS_SQL, [grove, "active"]);
      await refreshPlayerCreatures(db.pool);
    }, 60_000);

    it("grows player cards only while they are approved and active", async () => {
      const at = Date.parse("2027-03-01T00:00:00Z");
      const info = playerCreatureInfo(grove);
      if (!info) throw new Error("no player creature");
      const saved = { approvedAt: info.approvedAt, statusLog: info.statusLog };
      try {
        // Approved a week before `at`: half a week of growth at 0.5 per week, not a whole one from T0.
        info.approvedAt = at - WEEK;
        info.statusLog = [];
        const player = await castleOwner("Новачок");
        const offer = (await getCastleBuildings(db.pool, player, at)).recruits.find((o) => o.creature === grove);
        expect(offer?.available).toBe(0);
        expect(
          playerRecruitRates("grove-wardens", { "grove-dwelling-1": 1 }, loadContent().buildings, at - 2 * WEEK),
        ).toEqual({});
      } finally {
        info.approvedAt = saved.approvedAt;
        info.statusLog = saved.statusLog;
      }
    }, 60_000);

    it("numbers copies of a season winner and stops at the print run", async () => {
      const player = await castleOwner("Колекціонер");
      await db.pool.query("INSERT INTO ugc_season_results (season_id) VALUES ('test')");
      await db.pool.query(
        "INSERT INTO ugc_season_winners (season_id, creature_id, place, votes, print_run) VALUES ('test', $1, 1, 9, 1)",
        [grove],
      );
      await refreshPlayerCreatures(db.pool);
      const later = T0 + 8 * WEEK;
      expect(
        (await getCastleBuildings(db.pool, player, later)).recruits.find((o) => o.creature === grove)?.printLeft,
      ).toBe(1);
      const { card } = await recruitCard(db.pool, player, grove, later);
      const { rows } = await db.pool.query("SELECT print_number FROM player_cards WHERE id = $1", [card.id]);
      expect(rows[0].print_number).toBe(1);
      expect(card.printNumber).toBe(1);
      // The offer knows the run is sold out right away, without a refresh.
      expect(
        (await getCastleBuildings(db.pool, player, later)).recruits.find((o) => o.creature === grove)?.printLeft,
      ).toBe(0);
      await expect(recruitCard(db.pool, player, grove, later)).rejects.toMatchObject({ code: "none_available" });
    }, 60_000);
  },
);
