import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "../db/pool";
import type { Role } from "./roles";

export const SESSION_COOKIE = "atlas_session";
export const SESSION_TTL_DAYS = 30;

export interface Player {
  id: string;
  name: string;
  email: string | null;
  role: Role;
}

/** What a session is called in the database. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a session and returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(pool: Pool, playerId: string, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await pool.query("INSERT INTO sessions (id, player_id, expires_at) VALUES ($1, $2, $3)", [
    hashToken(token),
    playerId,
    expires,
  ]);
  return token;
}

export async function findSessionPlayer(pool: Pool, token: string, now = new Date()): Promise<Player | null> {
  const { rows } = await pool.query<Player>(
    `SELECT p.id, p.name, p.email, p.role
     FROM sessions s JOIN players p ON p.id = s.player_id
     WHERE s.id = $1 AND s.expires_at > $2`,
    [hashToken(token), now],
  );
  return rows[0] ?? null;
}

/**
 * A session with less than half of its life ahead gets a full one, so whoever plays is never signed out: a player
 * without an email would have no way back. Says whether the cookie has to be sent again.
 */
export async function renewSession(pool: Pool, token: string, now = new Date()): Promise<boolean> {
  const life = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  const { rowCount } = await pool.query(
    "UPDATE sessions SET expires_at = $2 WHERE id = $1 AND expires_at > $3 AND expires_at < $4",
    [hashToken(token), new Date(now.getTime() + life), now, new Date(now.getTime() + life / 2)],
  );
  return (rowCount ?? 0) > 0;
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query("DELETE FROM sessions WHERE id = $1", [hashToken(token)]);
}
