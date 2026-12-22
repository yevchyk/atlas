import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { gameNow } from "../clock";
import type { Pool } from "../db/pool";
import { nextLook, refreshFieldBattle, setFieldWatcher } from "./service";

const QUEUE = "field-battles";
/** Orders often come one after another: look ahead once, after the last of them. */
const SETTLE_MS = 1500;
/** A timer that fires a moment too early would find nothing to play. */
const LATE_MS = 250;

/**
 * Timers of the big battles. After every change the server looks ahead without new orders and sets one
 * timer for the next thing worth telling the player, or for the end. A lost or outdated timer does no harm:
 * a battle also catches up whenever somebody looks at it, and the outcome is the same.
 */
export async function startFieldTimers(
  pool: Pool,
  redisUrl: string,
  log: (msg: string) => void,
): Promise<() => Promise<void>> {
  const connection = () => new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: false });
  const queue = new Queue<{ battleId: string }>(QUEUE, { connection: connection() });
  const ready = await Promise.race([
    queue.waitUntilReady().then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)),
  ]);
  if (!ready) {
    await queue.close().catch(() => undefined);
    throw new Error("Redis did not answer within 3 s");
  }
  const worker = new Worker<{ battleId: string }>(
    QUEUE,
    async (job) => {
      await refreshFieldBattle(pool, job.data.battleId);
    },
    { connection: connection() },
  );
  worker.on("failed", (job, error) => log(`field battle ${job?.data.battleId} failed: ${error.message}`));

  const plan = async (battleId: string) => {
    const next = await nextLook(pool, battleId);
    if (!next) return;
    await queue.add(
      "look",
      { battleId },
      {
        delay: Math.max(0, next.at - gameNow()) + LATE_MS,
        jobId: `${battleId}-${next.tick}`,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  };
  const settling = new Map<string, NodeJS.Timeout>();
  const watch = (battleId: string) => {
    clearTimeout(settling.get(battleId));
    settling.set(
      battleId,
      setTimeout(() => {
        settling.delete(battleId);
        plan(battleId).catch((error: Error) => log(`field battle ${battleId}: no timer: ${error.message}`));
      }, SETTLE_MS),
    );
  };
  setFieldWatcher(watch);

  // Battles that went on while the server was down.
  const { rows } = await pool.query<{ id: string }>("SELECT id FROM field_battles WHERE status = 'active'");
  for (const { id } of rows) {
    await refreshFieldBattle(pool, id).catch((error: Error) => log(`field battle ${id}: ${error.message}`));
    watch(id);
  }

  return async () => {
    setFieldWatcher(() => undefined);
    for (const timer of settling.values()) clearTimeout(timer);
    await worker.close();
    await queue.close();
  };
}
