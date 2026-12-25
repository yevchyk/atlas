import type { LeaderGrowth, SquadHero } from "@atlas/battle/field";
import {
  heroLevelFromXp,
  heroName,
  type LeaderView,
  type PlayerNation,
  type SpellId,
  spellIds,
  spellsKnown,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import type { Pool, PoolClient } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { loadHeroConfig } from "../heroes/config";
import { addHeroXp, listHeroes } from "../heroes/service";

/** The captain comes with the nation; all other leaders are the player's hero cards. */
export const CAPTAIN = "captain";

/** What a leader of this level can do. */
export function skillsAt(
  of: { gift?: string | undefined; spells?: SpellId[] | undefined },
  level: number,
): Pick<LeaderView, "gift" | "spells" | "nextSpell"> {
  const { spells, next } = spellsKnown(of.spells ?? spellIds, level, loadFieldContent().campaign.leaders.spellsByLevel);
  return { gift: of.gift ?? null, spells, nextSpell: next };
}

interface CaptainRow {
  nation: PlayerNation;
  captain_xp: number;
  captain_battle: string | null;
  captain_out_until: Date | null;
}

/** Everybody who can lead a battle, the captain first. Empty for a player without a nation. */
export async function listLeaders(db: Pool | PoolClient, playerId: string, now = gameNow()): Promise<LeaderView[]> {
  const { rows } = await db.query<CaptainRow>(
    "SELECT nation, captain_xp, captain_battle, captain_out_until FROM army_players WHERE player_id = $1",
    [playerId],
  );
  const row = rows[0];
  if (!row) return [];
  const { captains, cards } = loadFieldContent().campaign.leaders;
  const captain = captains[row.nation];
  if (!captain) return [];
  const out = row.captain_out_until;
  const level = heroLevelFromXp(row.captain_xp, loadHeroConfig());
  return [
    {
      id: CAPTAIN,
      name: captain.name,
      title: null,
      model: captain.model,
      level,
      ...skillsAt(captain, level),
      battleId: row.captain_battle,
      outUntil: out && out.getTime() > now ? out.toISOString() : null,
    },
    ...(await listHeroes(db, playerId, now)).map((h) => {
      const title = loadContent().creatureById.get(h.creatureId)?.name ?? "Герой";
      const about = cards[h.creatureId];
      return {
        id: h.cardId,
        name: about ? heroName(about.names, h.cardId) : title,
        title,
        model: (about ?? captain).model,
        level: h.level,
        ...skillsAt(about ?? captain, h.level),
        battleId: h.battleId,
        outUntil: h.outUntil,
      };
    }),
  ];
}

/**
 * Puts a leader at the head of a battle: the wanted one, or the most experienced who is free. Null when nobody
 * is, or when the wanted one is not. The army of the player must be locked, so nobody leads two battles.
 */
export async function takeLeader(
  client: PoolClient,
  playerId: string,
  battleId: string,
  wanted: string | undefined,
  now = gameNow(),
): Promise<SquadHero | null> {
  const free = (await listLeaders(client, playerId, now)).filter((l) => l.battleId === null && l.outUntil === null);
  const able = wanted === undefined ? free.sort((a, b) => b.level - a.level) : free.filter((l) => l.id === wanted);
  for (const leader of able) {
    // The old card battles take heroes too, so a hero is only ours once this update has found it free.
    const { rowCount } =
      leader.id === CAPTAIN
        ? await client.query(
            "UPDATE army_players SET captain_battle = $2, captain_out_until = NULL WHERE player_id = $1 AND captain_battle IS NULL",
            [playerId, battleId],
          )
        : await client.query(
            "UPDATE heroes SET battle_id = $2, out_until = NULL WHERE card_id = $1 AND battle_id IS NULL",
            [leader.id, battleId],
          );
    if (rowCount !== 1) continue;
    const mana = (leader.level - 1) * loadFieldContent().campaign.leaders.manaPerLevel;
    return {
      id: leader.id,
      name: leader.name,
      model: leader.model,
      level: leader.level,
      spells: leader.spells,
      ...(leader.gift ? { gift: leader.gift } : {}),
      ...(mana > 0 ? { mana } : {}),
    };
  }
  return null;
}

/**
 * The battle is over: the leader has learned something, and rests for a while when their squad was routed.
 * Answers with the new level when this battle has brought one.
 */
export async function releaseLeader(
  client: PoolClient,
  playerId: string,
  leader: string,
  { routed, xp }: { routed: boolean; xp: number },
  now = gameNow(),
): Promise<LeaderGrowth | null> {
  const before = (await listLeaders(client, playerId, now)).find((l) => l.id === leader);
  await teachLeader(client, playerId, leader, { routed, xp }, now);
  const after = (await listLeaders(client, playerId, now)).find((l) => l.id === leader);
  if (!before || !after || after.level <= before.level) return null;
  return { level: after.level, learned: after.spells.find((s) => !before.spells.includes(s)) ?? null };
}

async function teachLeader(
  client: PoolClient,
  playerId: string,
  leader: string,
  { routed, xp }: { routed: boolean; xp: number },
  now: number,
): Promise<void> {
  const outUntil = routed ? new Date(now + loadHeroConfig().defeat.outHours * 3_600_000) : null;
  if (leader === CAPTAIN) {
    await client.query(
      `UPDATE army_players SET captain_battle = NULL, captain_out_until = $2, captain_xp = captain_xp + $3
       WHERE player_id = $1`,
      [playerId, outUntil, xp],
    );
    return;
  }
  await client.query("UPDATE heroes SET battle_id = NULL, out_until = $2 WHERE card_id = $1", [leader, outUntil]);
  await addHeroXp(client, leader, xp);
}
