import pg from "pg";

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

/** Creates a connection pool. One pool per process; close it on shutdown. */
export function createPool(connectionString: string): Pool {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // An idle connection can be killed by the server (restart, DROP DATABASE ... WITH (FORCE) in tests).
  // Without a listener that error would crash the process; the pool simply opens a new connection next time.
  pool.on("error", (error: Error & { code?: string }) => {
    if (error.code !== "57P01") console.error("idle database connection error:", error.message);
  });
  return pool;
}

/** Runs `fn` inside a transaction; rolls back on any error. */
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
