import type { WalletChanges } from "@atlas/shared";
import { type Pool, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadFieldContent } from "./content";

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
    return lesson;
  });
}
