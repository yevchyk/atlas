import { type UnitInput, unitFromCreature } from "@atlas/battle";
import {
  type CardKind,
  healWounds,
  levelFromXp,
  maxCardLevel,
  type PlayerCard,
  permanentStackSize,
  type SquadSlot,
  squadProblems,
  squadSizeFor,
} from "@atlas/shared";
import { healingPerHour } from "../castle/healing";
import { gameNow } from "../clock";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";

export class CardError extends Error {
  constructor(
    public readonly code:
      | "invalid_squad"
      | "not_your_card"
      | "card_busy"
      | "unknown_creature"
      | "empty_squad"
      | "card_wounded"
      | "not_wounded"
      | "insufficient_resources",
    message: string,
    public readonly problems: string[] = [],
  ) {
    super(message);
  }
}

interface CardRow {
  id: string;
  creature_id: string;
  kind: CardKind;
  level: number;
  xp: number;
  count: number | null;
  battle_id: string | null;
  wounded: number;
  wounded_at: Date | null;
  hero?: boolean;
}

/** Wounds of a permanent card at `now`, healed lazily at `perHour` (no healing while it fights). */
function woundsOf(row: CardRow, perHour: number, now: number) {
  if (row.kind !== "permanent" || row.wounded <= 0) return { wounded: 0, since: now, healedAt: null };
  if (row.battle_id) return { wounded: row.wounded, since: row.wounded_at?.getTime() ?? now, healedAt: null };
  return healWounds(row.wounded, row.wounded_at?.getTime() ?? now, perHour, now);
}

function toCard(row: CardRow, perHour = 0, now = gameNow()): PlayerCard {
  const { cards } = loadContent();
  const wounds = woundsOf(row, perHour, now);
  return {
    id: row.id,
    creatureId: row.creature_id,
    kind: row.kind,
    level: row.level,
    xp: row.xp,
    count:
      row.kind === "temporary" ? (row.count ?? 0) : Math.max(0, permanentStackSize(row.level, cards) - wounds.wounded),
    battleId: row.battle_id,
    wounded: wounds.wounded,
    healedAt: wounds.healedAt === null ? null : new Date(wounds.healedAt).toISOString(),
    hero: row.hero ?? false,
  };
}

/** Gives a new player the starter cards and their first squad, once. */
export async function ensureStarterCards(pool: Pool, playerId: string): Promise<void> {
  const { cards } = loadContent();
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ starter_granted: boolean }>(
      "SELECT starter_granted FROM players WHERE id = $1 FOR UPDATE",
      [playerId],
    );
    if (!rows[0] || rows[0].starter_granted) return;
    const ids = new Map<string, string>();
    for (const { creature } of cards.starter) {
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO player_cards (player_id, creature_id, kind) VALUES ($1, $2, 'permanent') RETURNING id",
        [playerId, creature],
      );
      ids.set(creature, inserted.rows[0]?.id ?? "");
    }
    const slots: SquadSlot[] = cards.starterFormation.map((f) => ({
      cardId: ids.get(f.creature) ?? "",
      row: f.row,
      slot: f.slot,
    }));
    await client.query(
      `INSERT INTO player_squads (player_id, slots) VALUES ($1, $2)
       ON CONFLICT (player_id) DO NOTHING`,
      [playerId, JSON.stringify(slots)],
    );
    await client.query("UPDATE players SET starter_granted = true WHERE id = $1", [playerId]);
  });
}

export async function listCards(pool: Pool, playerId: string, now = gameNow()): Promise<PlayerCard[]> {
  await ensureStarterCards(pool, playerId);
  const perHour = await healingPerHour(pool, playerId, now);
  const { rows } = await pool.query<CardRow>(
    `SELECT id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at,
            EXISTS (SELECT 1 FROM heroes h WHERE h.card_id = player_cards.id) AS hero
     FROM player_cards WHERE player_id = $1 AND lost_at IS NULL ORDER BY created_at, id`,
    [playerId],
  );
  return rows.map((row) => toCard(row, perHour, now));
}

/** Adds a card: a recruited permanent one, or temporary creatures from a point. */
export async function grantCard(
  db: Pool | PoolClient,
  playerId: string,
  creatureId: string,
  kind: CardKind,
  count?: number,
): Promise<PlayerCard> {
  if (!loadContent().creatureById.has(creatureId)) {
    throw new CardError("unknown_creature", `Немає істоти «${creatureId}».`);
  }
  const { rows } = await db.query<CardRow>(
    `INSERT INTO player_cards (player_id, creature_id, kind, count) VALUES ($1, $2, $3, $4)
     RETURNING id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at`,
    [playerId, creatureId, kind, kind === "temporary" ? Math.max(1, Math.trunc(count ?? 1)) : null],
  );
  return toCard(rows[0] as CardRow);
}

export async function playerLevel(db: Pool | PoolClient, playerId: string): Promise<number> {
  const { rows } = await db.query<{ level: number }>("SELECT level FROM players WHERE id = $1", [playerId]);
  return rows[0]?.level ?? 1;
}

/**
 * A card has one job at a time (squad, garrison, hero, battle). Every change of a job takes this lock for
 * the card's owner first and checks after it, so two changes never both see the card free. An advisory
 * lock, not the players row: FK inserts take KEY SHARE on that row, and placeOutpost updates it after the
 * wallet. Several players are locked in one order (by id), so two of them never wait for each other.
 */
export async function lockCardJobs(client: PoolClient, ...playerIds: string[]): Promise<void> {
  for (const id of [...new Set(playerIds)].sort()) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`cards:${id}`]);
  }
}

/** The player's cards that are still there: whether each is a hero and the battle it fights in. */
export async function cardJobs(
  client: PoolClient,
  playerId: string,
): Promise<Map<string, { hero: boolean; battleId: string | null }>> {
  const { rows } = await client.query<{ id: string; battle_id: string | null; hero: boolean }>(
    `SELECT id, battle_id, EXISTS (SELECT 1 FROM heroes h WHERE h.card_id = player_cards.id) AS hero
     FROM player_cards WHERE player_id = $1 AND lost_at IS NULL`,
    [playerId],
  );
  return new Map(rows.map((row) => [row.id, { hero: row.hero, battleId: row.battle_id }]));
}

export async function getSquad(pool: Pool, playerId: string): Promise<{ slots: SquadSlot[]; maxCards: number }> {
  await ensureStarterCards(pool, playerId);
  const { rows } = await pool.query<{ slots: SquadSlot[] }>("SELECT slots FROM player_squads WHERE player_id = $1", [
    playerId,
  ]);
  // Drop cards that are gone (a temporary card that died out).
  const alive = new Set((await listCards(pool, playerId)).map((c) => c.id));
  const slots = (rows[0]?.slots ?? []).filter((s) => alive.has(s.cardId));
  return { slots, maxCards: squadSizeFor(await playerLevel(pool, playerId), loadContent().cards) };
}

export async function setSquad(pool: Pool, playerId: string, slots: SquadSlot[]): Promise<SquadSlot[]> {
  await ensureStarterCards(pool, playerId);
  return withTransaction(pool, async (client) => {
    await lockCardJobs(client, playerId);
    const maxCards = squadSizeFor(await playerLevel(client, playerId), loadContent().cards);
    const problems = squadProblems(slots, maxCards);
    const cards = await cardJobs(client, playerId);
    const garrison = new Set(await garrisonCardIds(client, playerId));
    for (const slot of slots) {
      const card = cards.get(slot.cardId);
      if (!card) problems.push(`картка ${slot.cardId} не твоя`);
      else if (card.hero) problems.push(`картка ${slot.cardId} — герой: герої ведуть бій, а не б'ються в загоні`);
      else if (garrison.has(slot.cardId)) problems.push(`картка ${slot.cardId} обороняє замок`);
    }
    if (problems.length > 0) throw new CardError("invalid_squad", "Такий загін не можна зібрати.", problems);
    await client.query(
      `INSERT INTO player_squads (player_id, slots, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (player_id) DO UPDATE SET slots = EXCLUDED.slots, updated_at = now()`,
      [playerId, JSON.stringify(slots)],
    );
    return slots;
  });
}

/**
 * Marks the squad's cards as fighting in `battleId` and returns them as battle stacks.
 * All or nothing: if any card is already in another battle, nothing is locked.
 */
export async function lockSquadForBattle(
  client: PoolClient,
  playerId: string,
  battleId: string,
  idPrefix = "",
): Promise<UnitInput[]> {
  // Before reading the squad: a hero promoted meanwhile has left it by then.
  await lockCardJobs(client, playerId);
  const squad = await client.query<{ slots: SquadSlot[] }>("SELECT slots FROM player_squads WHERE player_id = $1", [
    playerId,
  ]);
  const slots = squad.rows[0]?.slots ?? [];
  if (slots.length === 0) throw new CardError("empty_squad", "Спершу збери загін.");
  return lockCardsForBattle(client, playerId, slots, battleId, idPrefix);
}

/**
 * Marks the given cards (in their places) as fighting in `battleId` and returns them as battle stacks.
 * All or nothing. Used for the squad and for a castle's garrison. Takes the owner's card-jobs lock; a
 * transaction that locks cards of two players takes both locks first (lockCardJobs orders them).
 */
export async function lockCardsForBattle(
  client: PoolClient,
  playerId: string,
  slots: readonly SquadSlot[],
  battleId: string,
  idPrefix = "",
): Promise<UnitInput[]> {
  await lockCardJobs(client, playerId);
  const content = loadContent();
  const ids = slots.map((s) => s.cardId);
  const { rows } = await client.query<CardRow>(
    `SELECT id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at FROM player_cards
     WHERE player_id = $1 AND id = ANY($2::uuid[]) AND lost_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM heroes h WHERE h.card_id = player_cards.id)
     ORDER BY id FOR UPDATE`,
    [playerId, ids],
  );
  if (rows.length !== ids.length) throw new CardError("not_your_card", "Частини карток загону вже немає.");
  const busy = rows.filter((r) => r.battle_id !== null);
  if (busy.length > 0)
    throw new CardError(
      "card_busy",
      "Деякі картки вже в іншому бою.",
      busy.map((r) => r.id),
    );
  const now = gameNow();
  const perHour = await healingPerHour(client, playerId, now);
  const cardsNow = new Map(rows.map((row) => [row.id, toCard(row, perHour, now)]));
  const empty = [...cardsNow.values()].filter((card) => card.count === 0);
  if (empty.length > 0) {
    throw new CardError(
      "card_wounded",
      "У деяких картках загону всі істоти поранені: вилікуй їх або прибери із загону.",
      empty.map((card) => card.id),
    );
  }
  // Save the healing so far: wounds stop healing while the card fights.
  for (const row of rows) {
    const wounds = woundsOf(row, perHour, now);
    if (row.kind === "permanent" && row.wounded > 0) {
      await client.query("UPDATE player_cards SET wounded = $2, wounded_at = $3 WHERE id = $1", [
        row.id,
        wounds.wounded,
        new Date(wounds.since),
      ]);
    }
  }
  await client.query("UPDATE player_cards SET battle_id = $2 WHERE id = ANY($1::uuid[])", [ids, battleId]);

  return slots.map((slot) => {
    const card = cardsNow.get(slot.cardId) as PlayerCard;
    const creature = content.creatureById.get(card.creatureId);
    if (!creature) throw new CardError("unknown_creature", `Немає істоти «${card.creatureId}».`);
    return unitFromCreature(creature, {
      id: `${idPrefix}${card.id}`,
      count: card.count,
      row: slot.row,
      slot: slot.slot,
      temporary: card.kind === "temporary",
    });
  });
}

/**
 * Frees the cards after a battle. Temporary cards keep only the creatures that survived; a temporary
 * card with none left is lost for good. Permanent cards keep their dead as wounded, who heal with time.
 */
export async function releaseCardsAfterBattle(
  client: PoolClient,
  battleId: string,
  survivors: ReadonlyMap<string, number>,
): Promise<{ lost: string[] }> {
  const { rows } = await client.query<CardRow>(
    "SELECT id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at FROM player_cards WHERE battle_id = $1 FOR UPDATE",
    [battleId],
  );
  const lost: string[] = [];
  for (const row of rows) {
    if (row.kind === "temporary") {
      const left = Math.max(0, Math.min(row.count ?? 0, survivors.get(row.id) ?? 0));
      await client.query(
        "UPDATE player_cards SET battle_id = NULL, count = $2, lost_at = CASE WHEN $2 = 0 THEN now() END WHERE id = $1",
        [row.id, left],
      );
      if (left === 0) lost.push(row.id);
    } else {
      // Creatures that did not survive are wounded, not lost: they heal from now on.
      const stack = permanentStackSize(row.level, loadContent().cards);
      const survived = survivors.get(row.id);
      const wounded = survived === undefined ? row.wounded : Math.max(0, stack - Math.max(0, survived));
      await client.query("UPDATE player_cards SET battle_id = NULL, wounded = $2, wounded_at = $3 WHERE id = $1", [
        row.id,
        wounded,
        new Date(gameNow()),
      ]);
    }
  }
  return { lost };
}

/** Adds XP to a card and levels it up (permanent cards grow their stack with the level). */
export async function addCardXp(client: Pool | PoolClient, cardId: string, xp: number): Promise<PlayerCard> {
  const { cards } = loadContent();
  const { rows } = await client.query<CardRow>(
    `UPDATE player_cards SET xp = xp + $2 WHERE id = $1
     RETURNING id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at`,
    [cardId, Math.max(0, Math.trunc(xp))],
  );
  const row = rows[0];
  if (!row) throw new CardError("not_your_card", "Такої картки немає.");
  const level = Math.min(maxCardLevel(cards), levelFromXp(row.xp, cards));
  if (level !== row.level) await client.query("UPDATE player_cards SET level = $2 WHERE id = $1", [cardId, level]);
  return toCard({ ...row, level });
}

/** Heals all wounded creatures of a permanent card at once, for the rarity's price per creature. */
export async function healCard(pool: Pool, playerId: string, cardId: string, now = gameNow()): Promise<PlayerCard> {
  const { cards, creatureById } = loadContent();
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<CardRow>(
      `SELECT id, creature_id, kind, level, xp, count, battle_id, wounded, wounded_at FROM player_cards
       WHERE id = $1 AND player_id = $2 AND lost_at IS NULL FOR UPDATE`,
      [cardId, playerId],
    );
    const row = rows[0];
    if (!row) throw new CardError("not_your_card", "Такої картки немає.");
    if (row.battle_id) throw new CardError("card_busy", "Картка зараз у бою.");
    const perHour = await healingPerHour(client, playerId, now);
    const { wounded } = woundsOf(row, perHour, now);
    if (wounded === 0) throw new CardError("not_wounded", "У картці немає поранених.");
    const rarity = creatureById.get(row.creature_id)?.rarity ?? "common";
    const price = cards.healing.costPerCreature[rarity] ?? {};
    const debit = Object.fromEntries(
      Object.entries(price)
        .filter(([, amount]) => (amount ?? 0) > 0)
        .map(([resource, amount]) => [resource, -(amount ?? 0) * wounded]),
    );
    if (Object.keys(debit).length > 0) {
      try {
        await changeWalletInTransaction(client, playerId, debit, {
          reason: "healing",
          ref: `card:${row.id}`,
          idempotencyKey: `heal:${row.id}:${row.wounded_at?.toISOString() ?? ""}:${row.wounded}`,
        });
      } catch (error) {
        const missing = (error as { missing?: unknown }).missing;
        if (missing) {
          throw new CardError("insufficient_resources", "Не вистачає ресурсів на лікування.", [
            JSON.stringify(missing),
          ]);
        }
        throw error;
      }
    }
    await client.query("UPDATE player_cards SET wounded = 0, wounded_at = $2 WHERE id = $1", [row.id, new Date(now)]);
    return toCard({ ...row, wounded: 0, wounded_at: new Date(now) }, perHour, now);
  });
}

/** Cards in the player's castle garrison (busy defending: not in the squad, not heroes). */
export async function garrisonCardIds(db: Pool | PoolClient, playerId: string): Promise<string[]> {
  const { rows } = await db.query<{ garrison: SquadSlot[] }>("SELECT garrison FROM castles WHERE owner_id = $1", [
    playerId,
  ]);
  return (rows[0]?.garrison ?? []).map((slot) => slot.cardId);
}
