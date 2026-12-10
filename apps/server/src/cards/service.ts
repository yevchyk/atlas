import { type UnitInput, unitFromCreature } from "@atlas/battle";
import {
  type CardKind,
  levelFromXp,
  maxCardLevel,
  type PlayerCard,
  permanentStackSize,
  type SquadSlot,
  squadProblems,
  squadSizeFor,
} from "@atlas/shared";
import { loadContent } from "../content";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";

export class CardError extends Error {
  constructor(
    public readonly code: "invalid_squad" | "not_your_card" | "card_busy" | "unknown_creature" | "empty_squad",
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
}

function toCard(row: CardRow): PlayerCard {
  const { cards } = loadContent();
  return {
    id: row.id,
    creatureId: row.creature_id,
    kind: row.kind,
    level: row.level,
    xp: row.xp,
    count: row.kind === "temporary" ? (row.count ?? 0) : permanentStackSize(row.level, cards),
    battleId: row.battle_id,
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

export async function listCards(pool: Pool, playerId: string): Promise<PlayerCard[]> {
  await ensureStarterCards(pool, playerId);
  const { rows } = await pool.query<CardRow>(
    `SELECT id, creature_id, kind, level, xp, count, battle_id FROM player_cards
     WHERE player_id = $1 AND lost_at IS NULL ORDER BY created_at, id`,
    [playerId],
  );
  return rows.map(toCard);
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
     RETURNING id, creature_id, kind, level, xp, count, battle_id`,
    [playerId, creatureId, kind, kind === "temporary" ? Math.max(1, Math.trunc(count ?? 1)) : null],
  );
  return toCard(rows[0] as CardRow);
}

export async function playerLevel(db: Pool | PoolClient, playerId: string): Promise<number> {
  const { rows } = await db.query<{ level: number }>("SELECT level FROM players WHERE id = $1", [playerId]);
  return rows[0]?.level ?? 1;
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
  const maxCards = squadSizeFor(await playerLevel(pool, playerId), loadContent().cards);
  const problems = squadProblems(slots, maxCards);
  const owned = new Set((await listCards(pool, playerId)).map((c) => c.id));
  for (const slot of slots) if (!owned.has(slot.cardId)) problems.push(`картка ${slot.cardId} не твоя`);
  if (problems.length > 0) throw new CardError("invalid_squad", "Такий загін не можна зібрати.", problems);
  await pool.query(
    `INSERT INTO player_squads (player_id, slots, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (player_id) DO UPDATE SET slots = EXCLUDED.slots, updated_at = now()`,
    [playerId, JSON.stringify(slots)],
  );
  return slots;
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
  const content = loadContent();
  const squad = await client.query<{ slots: SquadSlot[] }>("SELECT slots FROM player_squads WHERE player_id = $1", [
    playerId,
  ]);
  const slots = squad.rows[0]?.slots ?? [];
  if (slots.length === 0) throw new CardError("empty_squad", "Спершу збери загін.");
  const ids = slots.map((s) => s.cardId);
  const { rows } = await client.query<CardRow>(
    `SELECT id, creature_id, kind, level, xp, count, battle_id FROM player_cards
     WHERE player_id = $1 AND id = ANY($2::uuid[]) AND lost_at IS NULL ORDER BY id FOR UPDATE`,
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
  await client.query("UPDATE player_cards SET battle_id = $2 WHERE id = ANY($1::uuid[])", [ids, battleId]);

  return slots.map((slot) => {
    const card = toCard(rows.find((r) => r.id === slot.cardId) as CardRow);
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
 * card with none left is lost for good. Permanent cards come back whole.
 */
export async function releaseCardsAfterBattle(
  client: PoolClient,
  battleId: string,
  survivors: ReadonlyMap<string, number>,
): Promise<{ lost: string[] }> {
  const { rows } = await client.query<CardRow>(
    "SELECT id, creature_id, kind, level, xp, count, battle_id FROM player_cards WHERE battle_id = $1 FOR UPDATE",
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
      await client.query("UPDATE player_cards SET battle_id = NULL WHERE id = $1", [row.id]);
    }
  }
  return { lost };
}

/** Adds XP to a card and levels it up (permanent cards grow their stack with the level). */
export async function addCardXp(client: Pool | PoolClient, cardId: string, xp: number): Promise<PlayerCard> {
  const { cards } = loadContent();
  const { rows } = await client.query<CardRow>(
    `UPDATE player_cards SET xp = xp + $2 WHERE id = $1
     RETURNING id, creature_id, kind, level, xp, count, battle_id`,
    [cardId, Math.max(0, Math.trunc(xp))],
  );
  const row = rows[0];
  if (!row) throw new CardError("not_your_card", "Такої картки немає.");
  const level = Math.min(maxCardLevel(cards), levelFromXp(row.xp, cards));
  if (level !== row.level) await client.query("UPDATE player_cards SET level = $2 WHERE id = $1", [cardId, level]);
  return toCard({ ...row, level });
}
