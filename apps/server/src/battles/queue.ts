import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Pool } from "../db/pool";
import { refreshBattle, setDeadlineScheduler } from "./service";

const QUEUE = "battle-deadlines";

function connection(redisUrl: string): Redis {
  return new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: false });
}

/**
 * Turn deadlines as BullMQ delayed jobs: when a deadline passes, the job makes the battle catch up
 * (the player's strategy moves). Battles also catch up lazily whenever someone looks, so a lost job
 * only delays the move until then — it never changes the outcome.
 */
export async function startBattleTimers(
  pool: Pool,
  redisUrl: string,
  log: (msg: string) => void,
): Promise<() => Promise<void>> {
  const queue = new Queue(QUEUE, { connection: connection(redisUrl) });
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
      await refreshBattle(pool, job.data.battleId);
    },
    { connection: connection(redisUrl) },
  );
  worker.on("failed", (job, error) => log(`battle deadline ${job?.data.battleId} failed: ${error.message}`));

  setDeadlineScheduler(async (battleId, deadline) => {
    await queue.add(
      "deadline",
      { battleId },
      {
        delay: Math.max(0, deadline.getTime() - Date.now()),
        jobId: `${battleId}-${deadline.getTime()}`,
        removeOnComplete: true,
        removeOnFail: 100,
      },
    );
  });

  // Deadlines that passed while the server was down.
  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM battles WHERE status = 'active' AND turn_deadline <= now()",
  );
  for (const row of rows) await refreshBattle(pool, row.id);

  return async () => {
    setDeadlineScheduler(() => undefined);
    await worker.close();
    await queue.close();
  };
}
