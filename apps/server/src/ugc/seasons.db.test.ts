import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { creatureFromDraft } from "./creatures";
import { loadSeasons, seasonView, unvote, VoteError, vote } from "./seasons";
import { sampleDraft } from "./test-images";

const during = Date.parse("2027-01-10T12:00:00Z");
const after = Date.parse("2027-02-05T12:00:00Z");

describe.skipIf(!hasTestDatabase)("season votes (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let n = 0;

  const player = async (level = 2) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, $2) RETURNING id",
      [`Гравець ${++n}`, level],
    );
    return rows[0]?.id as string;
  };

  /** An approved player card, approved at `approvedAt`. */
  const card = async (authorId: string, approvedAt = "2026-12-05T00:00:00Z") => {
    const { rows } = await db.pool.query<{ id: string }>(
      `INSERT INTO ugc_submissions (author_id, state, draft, submitted_at) VALUES ($1, 'approved', $2, now()) RETURNING id`,
      [authorId, sampleDraft],
    );
    const creature = creatureFromDraft(rows[0]?.id as string, sampleDraft, "Автор", null);
    await db.pool.query(
      "INSERT INTO ugc_creatures (id, submission_id, author_id, creature, approved_at) VALUES ($1, $2, $3, $4, $5)",
      [creature.id, rows[0]?.id, authorId, creature, approvedAt],
    );
    return creature.id;
  };

  const code = async (run: Promise<unknown>) => {
    try {
      await run;
      return "ok";
    } catch (error) {
      if (error instanceof VoteError) return error.code;
      throw error;
    }
  };

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("counts one vote per card and hides the numbers until voting ends", async () => {
    const author = await player();
    const a = await card(author);
    const voter = await player();
    await vote(db.pool, voter, a, during);
    await vote(db.pool, voter, a, during);
    const view = await seasonView(db.pool, voter, during);
    const entry = view?.cards.find((c) => c.creature.id === a);
    expect(entry).toMatchObject({ myVote: true, votes: null });
    expect(view?.myVotesLeft).toBe(loadSeasons().votesPerPlayer - 1);

    const finished = await seasonView(db.pool, voter, after);
    expect(finished?.phase).toBe("finished");
    expect(finished?.cards.find((c) => c.creature.id === a)?.votes).toBe(1);
  });

  it("refuses votes for your own card, from low levels, outside the season and after voting", async () => {
    const author = await player();
    const own = await card(author);
    expect(await code(vote(db.pool, author, own, during))).toBe("own_card");
    // The level gate is data: off in the shipped config (players do not level up yet), on when set.
    expect(loadSeasons().minPlayerLevel).toBe(1);
    expect(await code(vote(db.pool, await player(1), own, during))).toBe("ok");
    loadSeasons().minPlayerLevel = 2;
    try {
      expect(await code(vote(db.pool, await player(1), own, during))).toBe("level_too_low");
    } finally {
      loadSeasons().minPlayerLevel = 1;
    }
    const old = await card(author, "2026-11-01T00:00:00Z");
    expect(await code(vote(db.pool, await player(), old, during))).toBe("not_in_season");
    expect(await code(vote(db.pool, await player(), own, after))).toBe("no_voting");
  });

  it("caps votes per season, also for parallel clicks, and lets a vote be taken back", async () => {
    const author = await player();
    const cards = [];
    for (let i = 0; i < 6; i++) cards.push(await card(author));
    const voter = await player();
    const limit = loadSeasons().votesPerPlayer;
    const results = await Promise.all(cards.map((id) => code(vote(db.pool, voter, id, during))));
    expect(results.filter((r) => r === "ok")).toHaveLength(limit);
    expect(results.filter((r) => r === "no_votes_left")).toHaveLength(cards.length - limit);

    const voted = cards[results.indexOf("ok")] as string;
    await unvote(db.pool, voter, voted, during);
    expect((await seasonView(db.pool, voter, during))?.myVotesLeft).toBe(1);
  });

  it("leaves removed cards out of the season", async () => {
    const author = await player();
    const gone = await card(author);
    await db.pool.query("UPDATE ugc_creatures SET status = 'removed' WHERE id = $1", [gone]);
    const view = await seasonView(db.pool, null, during);
    expect(view?.cards.map((c) => c.creature.id)).not.toContain(gone);
  });
});
