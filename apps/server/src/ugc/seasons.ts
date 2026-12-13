import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Creature,
  currentSeason,
  type Season,
  type SeasonPhase,
  type SeasonsConfig,
  seasonPhase,
  seasonsConfigSchema,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";

const file = fileURLToPath(new URL("../../../../content/ugc/seasons.json", import.meta.url));
let cached: SeasonsConfig | undefined;

export function loadSeasons(): SeasonsConfig {
  cached ??= seasonsConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

export class VoteError extends Error {
  constructor(
    public code: "no_voting" | "not_in_season" | "own_card" | "level_too_low" | "no_votes_left" | "not_found",
    message: string,
  ) {
    super(message);
  }
}

export interface SeasonCard {
  creature: Creature;
  /** Shown only after voting ends, so early numbers do not sway the rest. */
  votes: number | null;
  myVote: boolean;
  mine: boolean;
  /** Winner place, from the recorded results once voting has ended. Null for every other card. */
  place: number | null;
}

export interface SeasonView {
  season: Season;
  phase: SeasonPhase;
  cards: SeasonCard[];
  votesPerPlayer: number;
  myVotesLeft: number;
  minPlayerLevel: number;
}

/** Cards in the season: approved between cardsFrom and the end of voting, not taken out of the game. */
async function seasonCards(db: Pool | PoolClient, season: Season) {
  const { rows } = await db.query<{ id: string; creature: Creature; author_id: string | null; votes: number }>(
    `SELECT c.id, c.creature, c.author_id,
            (SELECT count(*)::int FROM ugc_votes v WHERE v.season_id = $1 AND v.creature_id = c.id) AS votes
     FROM ugc_creatures c
     WHERE c.status <> 'removed' AND c.approved_at >= $2 AND c.approved_at < $3
     ORDER BY c.approved_at`,
    [season.id, season.cardsFrom, season.votingEnd],
  );
  return rows;
}

export async function seasonView(pool: Pool, playerId: string | null, now = gameNow()): Promise<SeasonView | null> {
  const config = loadSeasons();
  const season = currentSeason(config, now);
  if (!season) return null;
  const phase = seasonPhase(season, now);
  const cards = await seasonCards(pool, season);
  const mine = playerId
    ? (
        await pool.query<{ creature_id: string }>(
          "SELECT creature_id FROM ugc_votes WHERE season_id = $1 AND voter_id = $2",
          [season.id, playerId],
        )
      ).rows.map((r) => r.creature_id)
    : [];
  // Winners are what was recorded when voting closed (see winners.ts), not the current order:
  // a card with no votes is never framed as a winner, even if few cards got votes.
  const places = new Map<string, number>();
  if (phase === "finished") {
    const { rows } = await pool.query<{ creature_id: string; place: number }>(
      "SELECT creature_id, place FROM ugc_season_winners WHERE season_id = $1",
      [season.id],
    );
    for (const row of rows) places.set(row.creature_id, row.place);
  }
  const list: SeasonCard[] = cards.map((c) => ({
    creature: c.creature,
    votes: phase === "finished" ? c.votes : null,
    myVote: mine.includes(c.id),
    mine: c.author_id !== null && c.author_id === playerId,
    place: places.get(c.id) ?? null,
  }));
  if (phase === "finished") {
    list.sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || (b.votes ?? 0) - (a.votes ?? 0));
  }
  return {
    season,
    phase,
    cards: list,
    votesPerPlayer: config.votesPerPlayer,
    myVotesLeft: Math.max(0, config.votesPerPlayer - mine.length),
    minPlayerLevel: config.minPlayerLevel,
  };
}

/** One vote per card, up to votesPerPlayer per season. Voting twice for the same card is a no-op. */
export async function vote(pool: Pool, playerId: string, creatureId: string, now = gameNow()): Promise<void> {
  const config = loadSeasons();
  const season = currentSeason(config, now);
  if (!season || seasonPhase(season, now) !== "voting") throw new VoteError("no_voting", "Зараз голосування немає.");
  await withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('vote:' || $1::text || $2::text))", [
      season.id,
      playerId,
    ]);
    const { rows: me } = await client.query<{ level: number }>("SELECT level FROM players WHERE id = $1", [playerId]);
    if ((me[0]?.level ?? 1) < config.minPlayerLevel) {
      throw new VoteError("level_too_low", `Голосувати можна з ${config.minPlayerLevel} рівня.`);
    }
    const card = (await seasonCards(client, season)).find((c) => c.id === creatureId);
    if (!card) throw new VoteError("not_in_season", "Ця картка не бере участі в сезоні.");
    if (card.author_id === playerId) throw new VoteError("own_card", "За свою картку голосувати не можна.");
    const { rows } = await client.query<{ n: number; already: boolean }>(
      `SELECT count(*)::int AS n, bool_or(creature_id = $3) AS already
       FROM ugc_votes WHERE season_id = $1 AND voter_id = $2`,
      [season.id, playerId, creatureId],
    );
    if (rows[0]?.already) return;
    if ((rows[0]?.n ?? 0) >= config.votesPerPlayer) {
      throw new VoteError(
        "no_votes_left",
        `У сезоні лише ${config.votesPerPlayer} голоси. Зніми один, щоб віддати інший.`,
      );
    }
    await client.query("INSERT INTO ugc_votes (season_id, voter_id, creature_id) VALUES ($1, $2, $3)", [
      season.id,
      playerId,
      creatureId,
    ]);
  });
}

export async function unvote(pool: Pool, playerId: string, creatureId: string, now = gameNow()): Promise<void> {
  const season = currentSeason(loadSeasons(), now);
  if (!season || seasonPhase(season, now) !== "voting") throw new VoteError("no_voting", "Зараз голосування немає.");
  await pool.query("DELETE FROM ugc_votes WHERE season_id = $1 AND voter_id = $2 AND creature_id = $3", [
    season.id,
    playerId,
    creatureId,
  ]);
}
