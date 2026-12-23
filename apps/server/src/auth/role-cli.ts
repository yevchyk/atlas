import { loadConfig } from "../config";
import { createPool } from "../db/pool";
import { isRole, ROLES, setRoleByEmail } from "./roles";

/** `pnpm --filter @atlas/server role:set <email> <player|moderator|admin>` */
const [email, role] = process.argv.slice(2);
if (!email || !role || !isRole(role)) {
  console.error(`usage: role:set <email> <${ROLES.join("|")}>`);
  process.exit(1);
}

const pool = createPool(loadConfig().databaseUrl);
try {
  if (await setRoleByEmail(pool, email, role)) console.log(`${email} → ${role}`);
  else {
    console.error(`no player with email ${email}`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
