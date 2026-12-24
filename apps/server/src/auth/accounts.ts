import { type Pool, withTransaction } from "../db/pool";
import { hashPassword } from "./password";

/** Sets a new password and ends every session of the player. False when there is no such player. */
export async function setPasswordByEmail(pool: Pool, email: string, password: string): Promise<boolean> {
  const hash = await hashPassword(password);
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "UPDATE players SET password_hash = $2 WHERE lower(email) = lower($1) RETURNING id",
      [email.trim(), hash],
    );
    if (!rows[0]) return false;
    await client.query("DELETE FROM sessions WHERE player_id = $1", [rows[0].id]);
    return true;
  });
}
