import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aliveCount } from "@atlas/battle";
import { type BattleReward, lairReward, type RewardsConfig, rewardsConfigSchema } from "@atlas/shared";
import { addCardXp, grantCard } from "../cards/service";
import type { Pool, PoolClient } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadHeroConfig } from "../heroes/config";
import { addHeroXp } from "../heroes/service";
import { type BattleRow, onBattleFinished } from "./service";

const file = fileURLToPath(new URL("../../../../content/battle/rewards.json", import.meta.url));
let cached: RewardsConfig | undefined;
export function loadRewardsConfig(): RewardsConfig {
  cached ??= rewardsConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

export interface PaidReward extends BattleReward {
  /** The temporary card the recruits went into, if any. */
  recruitCardId: string | null;
}

/**
 * Pays a finished battle, once: the battle_rewards row is the lock. Resources go through the wallet's
 * journal with an idempotency key; XP goes to every card that is still there after the battle.
 * Returns null when the battle was already paid (or is not over).
 */
export async function grantBattleRewards(client: PoolClient, battle: BattleRow): Promise<PaidReward | null> {
  const state = battle.state;
  if (!state.result || battle.kind !== "lair") return null;
  const claimed = await client.query(
    "INSERT INTO battle_rewards (battle_id, player_id, reward) VALUES ($1, $2, '{}') ON CONFLICT DO NOTHING RETURNING battle_id",
    [battle.id, battle.player_id],
  );
  if (claimed.rowCount === 0) return null;

  const level = Number(
    (await client.query<{ level: number }>("SELECT level FROM world_objects WHERE id = $1", [battle.target_id])).rows[0]
      ?.level ?? 1,
  );
  const lairStacks = state.input.sides.b.units.map((u) => ({ creatureId: u.creatureId, count: u.count }));
  const reward = lairReward(battle.id, level, state.result.winner === "a", lairStacks, loadRewardsConfig());

  if (Object.keys(reward.resources).length > 0) {
    await changeWalletInTransaction(client, battle.player_id, reward.resources, {
      reason: "battle_loot",
      ref: `battle:${battle.id}`,
      idempotencyKey: `battle:${battle.id}`,
    });
  }
  let recruitCardId: string | null = null;
  if (reward.recruit) {
    recruitCardId = (
      await grantCard(client, battle.player_id, reward.recruit.creatureId, "temporary", reward.recruit.count)
    ).id;
  }
  if (reward.xp > 0) {
    for (const unit of Object.values(state.units)) {
      if (unit.side !== "a") continue;
      // Temporary cards whose creatures all died are gone; nobody left to learn.
      if (unit.temporary && aliveCount(unit) === 0) continue;
      await addCardXp(client, unit.id, reward.xp);
    }
    if (battle.hero_id) {
      await addHeroXp(client, battle.hero_id, Math.round(reward.xp * loadHeroConfig().battleXpShare));
    }
  }
  const paid: PaidReward = { ...reward, recruitCardId };
  await client.query("UPDATE battle_rewards SET reward = $2 WHERE battle_id = $1", [battle.id, JSON.stringify(paid)]);
  return paid;
}

export async function getBattleReward(db: Pool | PoolClient, battleId: string): Promise<PaidReward | null> {
  const { rows } = await db.query<{ reward: PaidReward }>("SELECT reward FROM battle_rewards WHERE battle_id = $1", [
    battleId,
  ]);
  return rows[0]?.reward ?? null;
}

let registered = false;
/** Hooks rewards into battle endings (once per process). */
export function registerBattleRewards(): void {
  if (registered) return;
  registered = true;
  onBattleFinished(async (client, battle) => {
    await grantBattleRewards(client, battle);
  });
}
