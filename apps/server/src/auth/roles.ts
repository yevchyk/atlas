import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "../db/pool";
import type { Player } from "./sessions";

export const ROLES = ["player", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

/** An admin can do everything a moderator can; a moderator everything a player can. */
export function hasRole(player: Pick<Player, "role"> | null, needed: Role): boolean {
  if (!player) return false;
  return ROLES.indexOf(player.role) >= ROLES.indexOf(needed);
}

/**
 * Route guard: sends 401 for guests and 403 for players without the role.
 * Returns the player when the request may go on, otherwise null (the reply is already sent).
 */
export function requireRole(request: FastifyRequest, reply: FastifyReply, needed: Role): Player | null {
  const player = request.player;
  if (!player) {
    reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return null;
  }
  if (!hasRole(player, needed)) {
    reply.code(403).send({ error: "forbidden", message: "Немає доступу." });
    return null;
  }
  return player;
}

/** Sets a player's role by email. Returns false when no such player exists. */
export async function setRoleByEmail(pool: Pool, email: string, role: Role): Promise<boolean> {
  const { rowCount } = await pool.query("UPDATE players SET role = $2 WHERE lower(email) = lower($1)", [
    email.trim(),
    role,
  ]);
  return (rowCount ?? 0) > 0;
}
