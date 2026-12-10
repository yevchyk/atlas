import { randomBytes } from "node:crypto";
import pg from "pg";
import { runMigrations } from "../db/migrate";
import { createPool, type Pool } from "../db/pool";

/**
 * Database tests need a PostgreSQL + PostGIS server.
 * TEST_DATABASE_URL points at an admin connection (any database the user can CREATE DATABASE from).
 * Each test file gets its own fresh database, migrated, and dropped afterwards.
 * In CI REQUIRE_DB_TESTS=true makes a missing server an error instead of a skip.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl && process.env.REQUIRE_DB_TESTS === "true") {
  throw new Error("REQUIRE_DB_TESTS=true but TEST_DATABASE_URL is not set");
}

export const hasTestDatabase = Boolean(testDatabaseUrl);

export interface TestDatabase {
  url: string;
  pool: Pool;
  drop(): Promise<void>;
}

export async function createTestDatabase({ migrate = true } = {}): Promise<TestDatabase> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const name = `atlas_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const pool = createPool(url.toString());
  if (migrate) await runMigrations(pool);

  return {
    url: url.toString(),
    pool,
    async drop() {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: testDatabaseUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}
