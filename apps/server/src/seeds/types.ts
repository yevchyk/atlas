import type { Pool } from "../db/pool";

/** A named set of test data. Seeds run on a migrated, reset database. */
export interface SeedScenario {
  name: string;
  description: string;
  run(pool: Pool): Promise<void>;
}

/** Fixed ids so Lab pages and docs can refer to seeded entities. */
export const seedIds = {
  testPlayer: "00000000-0000-4000-8000-000000000001",
  /** A second player for trying trades in the Lab. */
  trader: "00000000-0000-4000-8000-000000000002",
} as const;
