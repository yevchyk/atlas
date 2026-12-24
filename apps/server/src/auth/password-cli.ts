import { loadConfig } from "../config";
import { createPool } from "../db/pool";
import { setPasswordByEmail } from "./accounts";

/** `pnpm --filter @atlas/server password:set <email> <new password>` — for somebody who has forgotten theirs. */
const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("usage: password:set <email> <new password, 8 characters or more>");
  process.exit(1);
}

const pool = createPool(loadConfig().databaseUrl);
try {
  if (await setPasswordByEmail(pool, email, password)) console.log(`${email}: new password set, signed out everywhere`);
  else {
    console.error(`no player with email ${email}`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
