import { setTimeout as sleep } from "node:timers/promises";
import type { TestDatabase } from "./db";

/**
 * Runs `calls` so that they really overlap, not only when the timing is lucky. Writes to `table` are held
 * back (reads are not) until every call is waiting for a database lock; then they all go on at once.
 * A check made before the write and not repeated under a lock is therefore caught every time.
 *
 * Every call must write to `table` or wait for one that does. The pool has 10 connections and the hold
 * takes one, so at most 9 calls.
 */
export async function runTogether<T>(
  db: TestDatabase,
  table: string,
  calls: Array<() => Promise<T>>,
): Promise<PromiseSettledResult<T>[]> {
  if (calls.length > 9) throw new Error("runTogether: at most 9 calls");
  const hold = await db.pool.connect();
  let holding = true;
  try {
    await hold.query("BEGIN");
    await hold.query(`LOCK TABLE ${table} IN SHARE MODE`);
    const work = Promise.allSettled(calls.map((call) => call()));
    const deadline = Date.now() + 10_000;
    let waiting = 0;
    while (waiting < calls.length && Date.now() < deadline) {
      await sleep(20);
      // Outside a transaction's snapshot of the statistics: each poll must see fresh rows.
      await hold.query("SELECT pg_stat_clear_snapshot()");
      const { rows } = await hold.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      waiting = rows[0]?.n ?? 0;
    }
    await hold.query("COMMIT");
    holding = false;
    const results = await work;
    if (waiting < calls.length) throw new Error(`runTogether: only ${waiting} of ${calls.length} calls overlapped`);
    return results;
  } finally {
    // Still holding means an error above: close the connection, which also lets the calls go.
    hold.release(holding);
  }
}
