import { type SquadSlot, squadProblems, squadSizeFor } from "@atlas/shared";
import { CardError, ensureStarterCards, listCards, lockCardJobs, playerLevel, readCards } from "../cards/service";
import { loadContent } from "../content";
import { type Pool, withTransaction } from "../db/pool";
import { CastleError } from "./errors";

/** The castle's garrison: cards that defend it, in their places. */
export async function getGarrison(pool: Pool, playerId: string): Promise<{ slots: SquadSlot[]; maxCards: number }> {
  const { rows } = await pool.query<{ garrison: SquadSlot[] }>("SELECT garrison FROM castles WHERE owner_id = $1", [
    playerId,
  ]);
  if (!rows[0]) throw new CastleError("no_castle", "Спершу заклади замок.");
  // Drop cards that are gone (a temporary card that died out), as the squad does.
  const alive = new Set((await listCards(pool, playerId)).map((c) => c.id));
  const slots = rows[0].garrison.filter((s) => alive.has(s.cardId));
  return { slots, maxCards: squadSizeFor(await playerLevel(pool, playerId), loadContent().cards) };
}

/**
 * Puts cards into the garrison. They leave the squad (busy defending); heroes cannot defend.
 * An empty garrison is allowed: then militia defends (content/castle/rules.json → siege.militia).
 */
export async function setGarrison(pool: Pool, playerId: string, slots: SquadSlot[]): Promise<SquadSlot[]> {
  await ensureStarterCards(pool, playerId);
  await withTransaction(pool, async (client) => {
    await lockCardJobs(client, playerId);
    const maxCards = squadSizeFor(await playerLevel(client, playerId), loadContent().cards);
    const problems = slots.length === 0 ? [] : squadProblems(slots, maxCards);
    const cards = new Map((await readCards(client, playerId)).map((c) => [c.id, c]));
    for (const slot of slots) {
      const card = cards.get(slot.cardId);
      if (!card) problems.push(`картка ${slot.cardId} не твоя`);
      else if (card.hero) problems.push(`картка ${slot.cardId} — герой`);
      else if (card.battleId) problems.push(`картка ${slot.cardId} зараз у бою`);
    }
    if (problems.length > 0) throw new CardError("invalid_squad", "Такий гарнізон не можна зібрати.", problems);
    const updated = await client.query("UPDATE castles SET garrison = $2 WHERE owner_id = $1", [
      playerId,
      JSON.stringify(slots),
    ]);
    if (updated.rowCount === 0) throw new CastleError("no_castle", "Спершу заклади замок.");
    // The defenders leave the squad.
    const ids = slots.map((slot) => slot.cardId);
    await client.query(
      `UPDATE player_squads SET slots = coalesce(
         (SELECT jsonb_agg(s) FROM jsonb_array_elements(slots) s WHERE NOT (s->>'cardId' = ANY($2::text[]))), '[]'::jsonb),
         updated_at = now()
       WHERE player_id = $1`,
      [playerId, ids],
    );
  });
  return slots;
}
