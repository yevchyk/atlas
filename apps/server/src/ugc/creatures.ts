import {
  type Building,
  type Creature,
  type CreatureDraft,
  creatureSchema,
  type LairPoolEntry,
  playerLairPool,
} from "@atlas/shared";
import { loadContent } from "../content";
import type { Pool, PoolClient } from "../db/pool";
import { artUrl } from "./art-routes";
import { loadUgcRules } from "./config";
import type { ApprovedSubmission } from "./moderation";
import { type WinnerInfo, winnerInfo } from "./winners";

export type PlayerCreatureStatus = "active" | "hidden" | "removed";

export interface StatusChange {
  status: PlayerCreatureStatus;
  /** Milliseconds since epoch. */
  at: number;
}

export interface PlayerCreature {
  creature: Creature;
  status: PlayerCreatureStatus;
  /** Season winner title, if any: a frame and a badge, never stats. */
  winner: WinnerInfo | null;
  /** Status changes after approval, oldest first. Before the first one the card was active. */
  statusLog: StatusChange[];
  authorId: string | null;
  approvedAt: number;
}

/** The card's status at a moment, from its change log. */
export function statusAt(player: PlayerCreature, at: number): PlayerCreatureStatus {
  let status: PlayerCreatureStatus = "active";
  for (const change of player.statusLog) {
    if (change.at > at) break;
    status = change.status;
  }
  return status;
}

/** SQL to set a card's status and log the change; $1 is the id, $2 the new status. */
export const SET_STATUS_SQL = `UPDATE ugc_creatures
  SET status = $2,
      status_log = status_log || jsonb_build_array(jsonb_build_object('status', $2::text, 'at', now()))
  WHERE id = $1`;

/**
 * Approved player creatures, kept in memory next to the content creatures. The game finds a creature by id
 * in `loadContent().creatureById`, so a player creature is added there too and works everywhere a content
 * creature does (cards, battles, replays). Refreshed at start-up and after every moderation decision.
 */
const registry = new Map<string, PlayerCreature>();

/** `ugc-` + 12 hex digits of the submission id: stable, short, never clashes with content ids. */
export const playerCreatureId = (submissionId: string) => `ugc-${submissionId.replace(/-/g, "").slice(0, 12)}`;

export function creatureFromDraft(
  submissionId: string,
  draft: CreatureDraft,
  authorName: string,
  artId: string | null,
): Creature {
  return creatureSchema.parse({
    ...draft,
    id: playerCreatureId(submissionId),
    art: { portrait: "portrait-placeholder", ...(artId ? { url: artUrl(artId) } : {}) },
    source: "community",
    author: authorName,
  });
}

/**
 * Inside the approval transaction: the card becomes a creature, its art becomes public,
 * and the author gets one permanent card of it.
 */
export async function createPlayerCreature(client: PoolClient, approved: ApprovedSubmission): Promise<Creature> {
  const creature = creatureFromDraft(approved.id, approved.draft, approved.authorName, approved.artId);
  await client.query("INSERT INTO ugc_creatures (id, submission_id, author_id, creature) VALUES ($1, $2, $3, $4)", [
    creature.id,
    approved.id,
    approved.authorId,
    creature,
  ]);
  if (approved.artId) await client.query("UPDATE ugc_art SET public = true WHERE id = $1", [approved.artId]);
  // Straight into player_cards: the creature reaches the in-memory registry only after the commit.
  await client.query("INSERT INTO player_cards (player_id, creature_id, kind) VALUES ($1, $2, 'permanent')", [
    approved.authorId,
    creature.id,
  ]);
  return creature;
}

/** Reloads every player creature from the database into the registry and the content map. */
export async function refreshPlayerCreatures(db: Pool | PoolClient): Promise<number> {
  const { rows } = await db.query<{
    id: string;
    creature: Creature;
    status: PlayerCreatureStatus;
    author_id: string | null;
    approved_at: Date;
    status_log: { status: PlayerCreatureStatus; at: string }[];
  }>("SELECT id, creature, status, status_log, author_id, approved_at FROM ugc_creatures");
  const creatures = loadContent().creatureById;
  const winners = await winnerInfo(db);
  for (const row of rows) {
    const creature = creatureSchema.parse(row.creature);
    registry.set(row.id, {
      creature,
      status: row.status,
      winner: winners.get(row.id) ?? null,
      statusLog: row.status_log
        .map((change) => ({ status: change.status, at: Date.parse(change.at) }))
        .sort((a, b) => a.at - b.at),
      authorId: row.author_id,
      approvedAt: row.approved_at.getTime(),
    });
    // Never shadow a content creature.
    const existing = creatures.get(row.id);
    if (!existing || existing.source === "community") creatures.set(row.id, creature);
  }
  return rows.length;
}

export const listPlayerCreatures = (): PlayerCreature[] =>
  [...registry.values()].sort((a, b) => a.approvedAt - b.approvedAt);

/**
 * Player creatures for a lair pool of the period starting at `periodStart`: ones approved before the
 * period began and active at that moment. Both are read as of the period start, so hiding or removing
 * a card mid-period changes only the next periods and a lair never changes in the middle of its period.
 */
export function playerLairEntries(periodStart: number, baseWeight: number): LairPoolEntry[] {
  const { lairWeight, lairMaxShare } = loadUgcRules().inGame;
  const ids = [...registry.values()]
    .filter((p) => p.approvedAt <= periodStart && statusAt(p, periodStart) === "active")
    .map((p) => p.creature.id);
  return playerLairPool(ids, baseWeight, lairWeight, lairMaxShare);
}

/**
 * Player cards in castle recruiting: every player creature of the castle's faction that was approved
 * and active at moment `at`, at `recruitPerWeek`, once the castle has a working dwelling of that faction
 * (issue #123). Rates change only at the moments `playerRecruitRateChanges` lists.
 */
export function playerRecruitRates(
  faction: string,
  working: Readonly<Record<string, number>>,
  buildings: readonly Building[],
  at: number,
): Record<string, number> {
  const perWeek = loadUgcRules().inGame.recruitPerWeek;
  if (perWeek <= 0) return {};
  const hasDwelling = buildings.some((b) => {
    const level = working[b.id] ?? 0;
    return b.faction === faction && level > 0 && (b.levels[level - 1]?.recruits ?? 0) > 0;
  });
  if (!hasDwelling) return {};
  const rates: Record<string, number> = {};
  for (const p of registry.values()) {
    if (p.creature.faction === faction && p.approvedAt <= at && statusAt(p, at) === "active") {
      rates[p.creature.id] = perWeek;
    }
  }
  return rates;
}

/** Moments when the faction's player recruit rates change: approvals and status changes. */
export function playerRecruitRateChanges(faction: string): number[] {
  const moments: number[] = [];
  for (const p of registry.values()) {
    if (p.creature.faction !== faction) continue;
    moments.push(p.approvedAt, ...p.statusLog.map((change) => change.at));
  }
  return moments;
}

export const playerCreatureInfo = (id: string): PlayerCreature | undefined => registry.get(id);

/** After a numbered copy of a winner was handed out: copy `number` is taken, so at least that many are printed. */
export function notePrinted(id: string, number: number): void {
  const winner = registry.get(id)?.winner;
  if (winner) winner.printed = Math.max(winner.printed, number);
}

/** Tests only: forget what earlier tests approved. */
export function clearPlayerCreatures(): void {
  const creatures = loadContent().creatureById;
  for (const id of registry.keys()) {
    if (creatures.get(id)?.source === "community") creatures.delete(id);
  }
  registry.clear();
}
