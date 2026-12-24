import type { StepCheck, StepsView, WalletChanges } from "@atlas/shared";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadPlayerConfig } from "./config";
import { addPlayerXp, getProgress } from "./levels";

export class StepError extends Error {
  constructor(
    public readonly code: "unknown_step" | "not_done",
    message: string,
  ) {
    super(message);
  }
}

const keyOf = (id: string) => `step:${id}`;

/** Everything a step can ask about is already in the player's records: nothing is noted down for the steps. */
async function doneChecks(db: Pool | PoolClient, playerId: string): Promise<Record<StepCheck, boolean>> {
  const { rows } = await db.query<Record<StepCheck, boolean>>(
    `SELECT
       EXISTS (SELECT 1 FROM army_players WHERE player_id = $1) AS nation,
       EXISTS (SELECT 1 FROM army_players WHERE player_id = $1 AND wild_at IS NOT NULL) AS wild,
       EXISTS (SELECT 1 FROM field_battles WHERE player_id = $1 AND kind = 'lair' AND winner = side) AS lair,
       EXISTS (SELECT 1 FROM players WHERE id = $1 AND outposts_placed > 0) AS outpost,
       EXISTS (SELECT 1 FROM castles WHERE owner_id = $1) AS castle,
       EXISTS (SELECT 1 FROM army_dwellings WHERE player_id = $1) AS dwelling,
       EXISTS (SELECT 1 FROM wallet_operations WHERE player_id = $1 AND reason = 'chest') AS chest,
       EXISTS (SELECT 1 FROM castle_forts f JOIN castles c ON c.id = f.castle_id
               WHERE c.owner_id = $1 AND jsonb_array_length(f.pieces) > 0) AS fort,
       EXISTS (SELECT 1 FROM heroes WHERE player_id = $1) AS hero`,
    [playerId],
  );
  return rows[0] as Record<StepCheck, boolean>;
}

export async function getSteps(pool: Pool, playerId: string): Promise<StepsView> {
  const { steps } = loadPlayerConfig();
  const [done, taken, progress] = await Promise.all([
    doneChecks(pool, playerId),
    pool.query<{ idempotency_key: string }>(
      "SELECT idempotency_key FROM wallet_operations WHERE player_id = $1 AND idempotency_key = ANY($2::text[])",
      [playerId, steps.map((s) => keyOf(s.id))],
    ),
    getProgress(pool, playerId),
  ]);
  const claimed = new Set(taken.rows.map((r) => r.idempotency_key));
  return {
    steps: steps.map(({ check, ...step }) => {
      const got = claimed.has(keyOf(step.id));
      // What was done once stays done, even when the hero has gone back to the cards since.
      return { ...step, done: done[check] || got, claimed: got };
    }),
    progress,
  };
}

/** Pays for a step that is done, once. A second tap changes nothing. */
export async function claimStep(pool: Pool, playerId: string, id: string): Promise<StepsView> {
  const step = loadPlayerConfig().steps.find((s) => s.id === id);
  if (!step) throw new StepError("unknown_step", "Такого кроку немає.");
  await withTransaction(pool, async (client) => {
    await client.query("SELECT 1 FROM players WHERE id = $1 FOR NO KEY UPDATE", [playerId]);
    const { applied } = await payOnce(client, playerId, step.id, step.reward);
    if (!applied) return;
    if (!(await doneChecks(client, playerId))[step.check]) {
      throw new StepError("not_done", "Цей крок ще не зроблено.");
    }
    await addPlayerXp(client, playerId, step.xp);
  });
  return getSteps(pool, playerId);
}

const payOnce = (client: PoolClient, playerId: string, id: string, reward: WalletChanges) =>
  changeWalletInTransaction(client, playerId, reward, {
    reason: "step",
    ref: keyOf(id),
    idempotencyKey: keyOf(id),
  });
