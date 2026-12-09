import type { HeroInput } from "@atlas/battle";
import {
  battleLimit,
  bestEffects,
  type HeroEffects,
  type HeroView,
  heroEffects,
  heroLevelFromXp,
  type LearnProblem,
  learnProblem,
  skillPoints,
  spentPoints,
} from "@atlas/shared";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { loadHeroConfig, loadHeroSkills } from "./config";

export class HeroError extends Error {
  constructor(
    public readonly code:
      | "not_your_card"
      | "not_permanent"
      | "card_busy"
      | "already_hero"
      | "too_many_heroes"
      | "not_a_hero"
      | "hero_busy"
      | "return_cooldown"
      | "nomad_cooldown"
      | "no_free_hero"
      | LearnProblem,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

interface HeroRow {
  card_id: string;
  creature_id: string;
  level: number;
  xp: number;
  promoted_at: Date;
  battle_id: string | null;
  skills: Record<string, number>;
  out_until: Date | null;
}

const HOUR = 3_600_000;

function toView(row: HeroRow, now = gameNow()): HeroView {
  const { returnAfterHours } = loadHeroConfig();
  return {
    cardId: row.card_id,
    creatureId: row.creature_id,
    level: row.level,
    xp: row.xp,
    promotedAt: row.promoted_at.toISOString(),
    returnAfter: new Date(row.promoted_at.getTime() + returnAfterHours * HOUR).toISOString(),
    battleId: row.battle_id,
    outUntil: row.out_until && row.out_until.getTime() > now ? row.out_until.toISOString() : null,
    skills: row.skills,
    points: skillPoints(row.level, loadHeroSkills()),
    freePoints: skillPoints(row.level, loadHeroSkills()) - spentPoints(row.skills),
    effects: heroEffects(row.skills, loadHeroSkills()),
  };
}

const selectHeroes = `SELECT h.card_id, c.creature_id, h.level, h.xp, h.promoted_at, h.battle_id, h.skills, h.out_until
  FROM heroes h JOIN player_cards c ON c.id = h.card_id`;

export async function listHeroes(db: Pool | PoolClient, playerId: string, now = gameNow()): Promise<HeroView[]> {
  const { rows } = await db.query<HeroRow>(`${selectHeroes} WHERE h.player_id = $1 ORDER BY h.promoted_at`, [playerId]);
  return rows.map((row) => toView(row, now));
}

/**
 * Nomad mode: a player without a castle changes heroes at most once per pause. Locks the player row,
 * so hero changes of one player happen one at a time.
 */
async function checkNomad(client: PoolClient, playerId: string, now: number): Promise<void> {
  const { rows } = await client.query<{ hero_changed_at: Date | null; has_castle: boolean }>(
    `SELECT hero_changed_at, EXISTS (SELECT 1 FROM castles WHERE owner_id = $1) AS has_castle
     FROM players WHERE id = $1 FOR UPDATE`,
    [playerId],
  );
  const row = rows[0];
  if (!row || row.has_castle || !row.hero_changed_at) return;
  const after = row.hero_changed_at.getTime() + loadHeroConfig().nomadChangeAfterHours * HOUR;
  if (now < after) {
    throw new HeroError("nomad_cooldown", "Без замку героїв міняють рідко. Ще не час.", {
      after: new Date(after).toISOString(),
    });
  }
}

/** Makes a permanent card a hero: it leaves the squad and lets one more battle run at once. */
export async function promoteHero(pool: Pool, playerId: string, cardId: string, now = gameNow()): Promise<HeroView> {
  const config = loadHeroConfig();
  await withTransaction(pool, async (client) => {
    await checkNomad(client, playerId, now);
    const card = await client.query<{ kind: string; battle_id: string | null }>(
      "SELECT kind, battle_id FROM player_cards WHERE id = $1 AND player_id = $2 AND lost_at IS NULL FOR UPDATE",
      [cardId, playerId],
    );
    const row = card.rows[0];
    if (!row) throw new HeroError("not_your_card", "Такої картки немає.");
    if (row.kind !== "permanent") throw new HeroError("not_permanent", "Героєм стає лише постійна картка.");
    if (row.battle_id) throw new HeroError("card_busy", "Картка зараз у бою.");
    const garrison = await client.query("SELECT 1 FROM castles WHERE owner_id = $1 AND garrison @> $2::jsonb", [
      playerId,
      JSON.stringify([{ cardId }]),
    ]);
    if ((garrison.rowCount ?? 0) > 0) throw new HeroError("card_busy", "Картка обороняє замок.");
    const heroes = await client.query<{ card_id: string }>("SELECT card_id FROM heroes WHERE player_id = $1", [
      playerId,
    ]);
    if (heroes.rows.some((h) => h.card_id === cardId)) throw new HeroError("already_hero", "Картка вже герой.");
    if (heroes.rows.length >= config.maxHeroes) {
      throw new HeroError("too_many_heroes", `Героїв може бути не більше ${config.maxHeroes}.`);
    }
    await client.query("INSERT INTO heroes (card_id, player_id, promoted_at) VALUES ($1, $2, $3)", [
      cardId,
      playerId,
      new Date(now),
    ]);
    // The hero leaves the squad.
    await client.query(
      `UPDATE player_squads SET slots = coalesce(
         (SELECT jsonb_agg(s) FROM jsonb_array_elements(slots) s WHERE s->>'cardId' <> $2), '[]'::jsonb),
         updated_at = now()
       WHERE player_id = $1`,
      [playerId, cardId],
    );
    await client.query("UPDATE players SET hero_changed_at = $2 WHERE id = $1", [playerId, new Date(now)]);
  });
  const hero = (await listHeroes(pool, playerId)).find((h) => h.cardId === cardId);
  return hero as HeroView;
}

/** Sends a hero back into the cards (not into the squad): only after the pause and not mid-battle. */
export async function returnHero(pool: Pool, playerId: string, cardId: string, now = gameNow()): Promise<void> {
  const config = loadHeroConfig();
  await withTransaction(pool, async (client) => {
    await checkNomad(client, playerId, now);
    const { rows } = await client.query<{ promoted_at: Date; battle_id: string | null }>(
      "SELECT promoted_at, battle_id FROM heroes WHERE card_id = $1 AND player_id = $2 FOR UPDATE",
      [cardId, playerId],
    );
    const hero = rows[0];
    if (!hero) throw new HeroError("not_a_hero", "Ця картка не герой.");
    if (hero.battle_id) throw new HeroError("hero_busy", "Герой зараз веде бій.");
    const after = hero.promoted_at.getTime() + config.returnAfterHours * HOUR;
    if (now < after) {
      throw new HeroError("return_cooldown", "Повернути героя в загін можна пізніше.", {
        after: new Date(after).toISOString(),
      });
    }
    await client.query("DELETE FROM heroes WHERE card_id = $1", [cardId]);
    await client.query("UPDATE players SET hero_changed_at = $2 WHERE id = $1", [playerId, new Date(now)]);
  });
}

/** How many battles the player may run at once now. */
export async function playerBattleLimit(db: Pool | PoolClient, playerId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM heroes WHERE player_id = $1", [
    playerId,
  ]);
  return battleLimit(rows[0]?.n ?? 0, loadHeroConfig());
}

/**
 * Puts a free hero (the strongest) at the head of a battle; null when none is free. A hero out after a
 * lost battle is back by itself once its time has passed (lazy: nothing runs at that moment).
 */
export async function assignHero(
  client: PoolClient,
  playerId: string,
  battleId: string,
  now = gameNow(),
): Promise<string | null> {
  const { rows } = await client.query<{ card_id: string }>(
    `UPDATE heroes SET battle_id = $2, out_until = NULL WHERE card_id = (
       SELECT card_id FROM heroes
       WHERE player_id = $1 AND battle_id IS NULL AND (out_until IS NULL OR out_until <= $3)
       ORDER BY level DESC, xp DESC, promoted_at LIMIT 1 FOR UPDATE)
     RETURNING card_id`,
    [playerId, battleId, new Date(now)],
  );
  const hero = rows[0]?.card_id ?? null;
  if (hero || loadHeroConfig().defeat.withoutHero === "allow") return hero;
  const any = await client.query("SELECT 1 FROM heroes WHERE player_id = $1 LIMIT 1", [playerId]);
  if ((any.rowCount ?? 0) > 0) {
    throw new HeroError("no_free_hero", "Усі герої зайняті або ще не оговталися після поразки.");
  }
  return null;
}

/** Frees the hero of a finished battle; after a lost battle it is out for a while. */
export async function releaseHero(client: PoolClient, battleId: string, lost = false, now = gameNow()): Promise<void> {
  const outUntil = lost ? new Date(now + loadHeroConfig().defeat.outHours * HOUR) : null;
  await client.query("UPDATE heroes SET battle_id = NULL, out_until = $2 WHERE battle_id = $1", [battleId, outUntil]);
}

/** Adds XP to a hero and levels it up. */
export async function addHeroXp(client: PoolClient, cardId: string, xp: number): Promise<void> {
  const { rows } = await client.query<{ xp: number }>(
    "UPDATE heroes SET xp = xp + $2 WHERE card_id = $1 RETURNING xp",
    [cardId, Math.max(0, Math.trunc(xp))],
  );
  const total = rows[0]?.xp;
  if (total === undefined) return;
  await client.query("UPDATE heroes SET level = $2 WHERE card_id = $1", [
    cardId,
    heroLevelFromXp(total, loadHeroConfig()),
  ]);
}

const learnMessages: Record<LearnProblem, string> = {
  unknown_skill: "Такої навички немає.",
  max_rank: "Навичка вже найвищого рангу.",
  no_points: "Немає вільних очок навичок: герой отримає їх із рівнем.",
  tier_locked: "Спершу вклади більше очок у цю гілку.",
};

/** Spends one skill point of a hero on one rank of `skillId`. */
export async function learnSkill(pool: Pool, playerId: string, cardId: string, skillId: string): Promise<HeroView> {
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ level: number; skills: Record<string, number> }>(
      "SELECT level, skills FROM heroes WHERE card_id = $1 AND player_id = $2 FOR UPDATE",
      [cardId, playerId],
    );
    const hero = rows[0];
    if (!hero) throw new HeroError("not_a_hero", "Ця картка не герой.");
    const problem = learnProblem(hero.level, hero.skills, skillId, loadHeroSkills());
    if (problem) throw new HeroError(problem, learnMessages[problem]);
    const skills = { ...hero.skills, [skillId]: (hero.skills[skillId] ?? 0) + 1 };
    await client.query("UPDATE heroes SET skills = $2 WHERE card_id = $1", [cardId, JSON.stringify(skills)]);
  });
  return (await listHeroes(pool, playerId)).find((h) => h.cardId === cardId) as HeroView;
}

/** Effects that work for the player outside battle (building, view): the best among their heroes. */
export async function playerHeroEffects(db: Pool | PoolClient, playerId: string): Promise<HeroEffects> {
  const { rows } = await db.query<{ skills: Record<string, number> }>(
    "SELECT skills FROM heroes WHERE player_id = $1",
    [playerId],
  );
  return bestEffects(rows.map((row) => heroEffects(row.skills, loadHeroSkills())));
}

/**
 * The hero as the battle engine sees it (issue H3): the creature's name, its hero level, the battle
 * shares of its skills and the creature's hero ability.
 */
export async function heroForBattle(db: Pool | PoolClient, cardId: string): Promise<HeroInput> {
  const { rows } = await db.query<{ level: number; skills: Record<string, number>; creature_id: string }>(
    `SELECT h.level, h.skills, c.creature_id FROM heroes h JOIN player_cards c ON c.id = h.card_id
     WHERE h.card_id = $1`,
    [cardId],
  );
  const row = rows[0];
  if (!row) throw new HeroError("not_a_hero", "Ця картка не герой.");
  const creature = loadContent().creatureById.get(row.creature_id);
  const effects = heroEffects(row.skills, loadHeroSkills());
  return {
    id: cardId,
    name: creature?.name ?? row.creature_id,
    creatureId: row.creature_id,
    level: row.level,
    bonus: { attack: effects["battle-attack"] ?? 0, defense: effects["battle-defense"] ?? 0 },
    ...(creature?.heroAbility ? { ability: creature.heroAbility } : {}),
  };
}
