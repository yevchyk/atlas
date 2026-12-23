import { setTimeout as sleep } from "node:timers/promises";
import type { Pool, PoolClient } from "../db/pool";
import type { TestDatabase } from "./db";

/**
 * Runs `inner` in the middle of `outer`: right before `outer` sends its first query that contains `before`.
 * `outer` goes on when `inner` is done, or when `inner` waits for a database lock (then `outer` holds that
 * lock, and `inner` ends after it). So the worst moment for two requests to cross is hit every time.
 *
 * `outer` must use the pool it is given; `inner` uses the ordinary one.
 */
export async function runInside<T, U>(
  db: TestDatabase,
  outer: (pool: Pool) => Promise<T>,
  before: string,
  inner: () => Promise<U>,
): Promise<[PromiseSettledResult<T>, PromiseSettledResult<U>]> {
  let work: Promise<PromiseSettledResult<U>> | null = null;

  const startInner = async () => {
    let done = false;
    work = Promise.allSettled([inner()]).then(([result]) => {
      done = true;
      return result;
    });
    const deadline = Date.now() + 10_000;
    while (!done) {
      const { rows } = await db.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      if ((rows[0]?.n ?? 0) > 0) return;
      if (Date.now() > deadline) throw new Error("runInside: the inner call neither ended nor waited for a lock");
      await sleep(10);
    }
  };

  const watch = <C extends Pool | PoolClient>(target: C): C =>
    new Proxy(target, {
      get(object, key) {
        const value = Reflect.get(object, key);
        if (typeof value !== "function") return value;
        if (key === "query") {
          return async (text: string, values?: unknown[]) => {
            if (!work && text.includes(before)) await startInner();
            return object.query(text, values);
          };
        }
        if (key === "connect") return async () => watch((await (object as Pool).connect()) as PoolClient);
        return value.bind(object);
      },
    });

  const [first] = await Promise.allSettled([outer(watch(db.pool))]);
  if (!work) {
    if (first.status === "rejected") throw first.reason;
    throw new Error(`runInside: the outer call never sent a query with "${before}"`);
  }
  return [first, await work];
}
