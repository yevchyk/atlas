import { otherSide } from "@atlas/battle/field";
import { type Army, afterBattle, type Bestiary, type WalletChanges } from "@atlas/shared";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadFieldContent } from "./content";

/**
 * Writes the beasts of the first battle into the bestiary: it is not empty for whoever has just beaten three kinds.
 * They count as met and not as beaten, so the page of a new beast and its reward are still ahead.
 */
export async function noteFirstFoes(client: PoolClient, playerId: string): Promise<void> {
  const { rows } = await client.query<{ bestiary: Bestiary }>(
    `SELECT a.bestiary FROM army_players a JOIN players p ON p.id = a.player_id
     WHERE a.player_id = $1 AND p.lesson_at IS NOT NULL FOR UPDATE OF a`,
    [playerId],
  );
  if (!rows[0]) return;
  const { first, troops } = loadFieldContent();
  const felled: Army = {};
  for (const { troop, count } of first[otherSide(first.player)].squads) {
    felled[troop] = (felled[troop] ?? 0) + (count ?? troops[troop]?.count ?? 0);
  }
  await client.query("UPDATE army_players SET bestiary = $2 WHERE player_id = $1", [
    playerId,
    JSON.stringify(afterBattle(rows[0].bestiary, felled, false).bestiary),
  ]);
}

/**
 * The first battle is played on the phone, so the server takes the player's word for it: the gift is small and
 * comes once. Empty for whoever has had it.
 */
export function giveLesson(pool: Pool, playerId: string): Promise<WalletChanges> {
  const { lesson } = loadFieldContent().campaign;
  return withTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      "UPDATE players SET lesson_at = now() WHERE id = $1 AND lesson_at IS NULL",
      [playerId],
    );
    if (rowCount !== 1) return {};
    await changeWalletInTransaction(client, playerId, lesson, {
      reason: "lesson",
      ref: "first-battle",
      idempotencyKey: `lesson:${playerId}`,
    });
    await noteFirstFoes(client, playerId);
    return lesson;
  });
}
