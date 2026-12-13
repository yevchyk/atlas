import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadContent } from "../content";
import { withTransaction } from "../db/pool";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { clearPlayerCreatures, creatureFromDraft, listPlayerCreatures, refreshPlayerCreatures } from "./creatures";
import { loadSeasons, seasonView, vote } from "./seasons";
import { sampleDraft } from "./test-images";
import { ensureSeasonResults, takePrintNumber } from "./winners";

const during = Date.parse("2027-01-10T12:00:00Z");
const after = Date.parse("2027-02-05T12:00:00Z");

describe.skipIf(!hasTestDatabase)("season winners (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let n = 0;
  const cards: string[] = [];

  const player = async () => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [`Гравець ${++n}`],
    );
    return rows[0]?.id as string;
  };

  beforeAll(async () => {
    clearPlayerCreatures();
    db = await createTestDatabase();
    const author = await player();
    // Five cards; card i gets i votes, so the last ones win.
    for (let i = 0; i < 5; i++) {
      const { rows } = await db.pool.query<{ id: string }>(
        "INSERT INTO ugc_submissions (author_id, state, draft, submitted_at) VALUES ($1, 'approved', $2, now()) RETURNING id",
        [author, sampleDraft],
      );
      const creature = creatureFromDraft(rows[0]?.id as string, { ...sampleDraft, name: `Картка ${i}` }, "Автор", null);
      await db.pool.query(
        "INSERT INTO ugc_creatures (id, submission_id, author_id, creature, approved_at) VALUES ($1, $2, $3, $4, $5)",
        [creature.id, rows[0]?.id, author, creature, `2026-12-0${i + 1}T00:00:00Z`],
      );
      cards.push(creature.id);
    }
    for (let i = 0; i < 5; i++) {
      for (let v = 0; v < i; v++) {
        const voter = await player();
        await vote(db.pool, voter, cards[i] as string, during);
      }
    }
  });

  afterAll(async () => {
    clearPlayerCreatures();
    await db?.drop();
  });

  it("decides nothing before voting ends", async () => {
    expect(await ensureSeasonResults(db.pool, during)).toEqual([]);
  });

  it("decides the top cards exactly once, also when asked in parallel", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => ensureSeasonResults(db.pool, after)));
    expect(results.flat()).toEqual([loadSeasons().seasons[0]?.id]);
    expect(await ensureSeasonResults(db.pool, after)).toEqual([]);

    const { rows } = await db.pool.query<{ creature_id: string; place: number; votes: number }>(
      "SELECT creature_id, place, votes FROM ugc_season_winners ORDER BY place",
    );
    const winners = loadSeasons().seasons[0]?.winners ?? 0;
    expect(rows).toHaveLength(winners);
    expect(rows.map((r) => r.creature_id)).toEqual(cards.slice().reverse().slice(0, winners));
    expect(rows[0]).toMatchObject({ place: 1, votes: 4 });
  });

  it("frames only recorded winners on the finished season page", async () => {
    const view = await seasonView(db.pool, null, after);
    const winners = loadSeasons().seasons[0]?.winners ?? 0;
    const placed = view?.cards.filter((c) => c.place !== null) ?? [];
    expect(placed.map((c) => c.creature.id)).toEqual(cards.slice().reverse().slice(0, winners));
    // Card 0 got no votes: listed, but never a winner, even if fewer cards had votes than winner places.
    expect(view?.cards.find((c) => c.creature.id === cards[0])?.place).toBeNull();
  });

  it("gives winners a title but never changes their stats", async () => {
    await refreshPlayerCreatures(db.pool);
    const winner = listPlayerCreatures().find((p) => p.creature.id === cards[4]);
    expect(winner?.winner).toMatchObject({ place: 1, seasonName: loadSeasons().seasons[0]?.name });
    expect(winner?.creature.stats).toEqual(sampleDraft.stats);
    expect(loadContent().creatureById.get(cards[4] as string)?.stats).toEqual(sampleDraft.stats);
    expect(listPlayerCreatures().find((p) => p.creature.id === cards[0])?.winner).toBeNull();
  });

  it("hands out numbered copies up to the print run, even in parallel", async () => {
    await db.pool.query("UPDATE ugc_season_winners SET print_run = 3 WHERE creature_id = $1", [cards[4]]);
    const numbers = await Promise.all(
      Array.from({ length: 6 }, () =>
        withTransaction(db.pool, (client) => takePrintNumber(client, cards[4] as string)),
      ),
    );
    expect(numbers.filter((x) => x !== null).sort()).toEqual([1, 2, 3]);
    expect(numbers.filter((x) => x === null)).toHaveLength(3);
    expect(await withTransaction(db.pool, (client) => takePrintNumber(client, cards[0] as string))).toBeNull();
  });
});
