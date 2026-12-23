import { randomInt } from "node:crypto";
import type { Pool, PoolClient } from "../db/pool";

/** No 0/O, 1/I/L: codes are read off a phone screen and typed by hand. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

export interface Invite {
  id: string;
  code: string;
  usesLeft: number;
  maxUses: number;
  expiresAt: string | null;
  note: string | null;
  createdAt: string;
  usedBy: string[];
}

/** Codes are stored without separators in upper case; players may type them any way. */
export const normalizeInviteCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** For display: ABCD-EFGH. */
export const formatInviteCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

export async function createInvite(
  pool: Pool,
  input: { createdBy: string; uses: number; expiresAt: Date | null; note: string | null },
): Promise<Invite> {
  // A clash among 31^8 codes is unlikely but cheap to retry.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO invites (code, created_by, uses_left, max_uses, expires_at, note)
       VALUES ($1, $2, $3, $3, $4, $5) ON CONFLICT (code) DO NOTHING RETURNING id`,
      [generateInviteCode(), input.createdBy, input.uses, input.expiresAt, input.note],
    );
    if (rows[0]) return (await listInvites(pool, rows[0].id))[0] as Invite;
  }
  throw new Error("could not generate a unique invite code");
}

export async function listInvites(pool: Pool, id?: string): Promise<Invite[]> {
  const { rows } = await pool.query<{
    id: string;
    code: string;
    uses_left: number;
    max_uses: number;
    expires_at: Date | null;
    note: string | null;
    created_at: Date;
    used_by: string[];
  }>(
    `SELECT i.id, i.code, i.uses_left, i.max_uses, i.expires_at, i.note, i.created_at,
            COALESCE(array_agg(p.name ORDER BY u.used_at) FILTER (WHERE p.id IS NOT NULL), '{}') AS used_by
     FROM invites i
     LEFT JOIN invite_uses u ON u.invite_id = i.id
     LEFT JOIN players p ON p.id = u.player_id
     WHERE $1::uuid IS NULL OR i.id = $1
     GROUP BY i.id
     ORDER BY i.created_at DESC
     LIMIT 200`,
    [id ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    code: formatInviteCode(r.code),
    usesLeft: r.uses_left,
    maxUses: r.max_uses,
    expiresAt: r.expires_at?.toISOString() ?? null,
    note: r.note,
    createdAt: r.created_at.toISOString(),
    usedBy: r.used_by,
  }));
}

/**
 * Takes one use of the code for the player, inside the registration transaction.
 * The conditional UPDATE is atomic: two registrations racing for the last use get one success.
 * Returns false when the code is unknown, used up or expired.
 */
export async function consumeInvite(client: PoolClient, code: string, playerId: string, now = new Date()) {
  const { rows } = await client.query<{ id: string }>(
    `UPDATE invites SET uses_left = uses_left - 1
     WHERE code = $1 AND uses_left > 0 AND (expires_at IS NULL OR expires_at > $2)
     RETURNING id`,
    [normalizeInviteCode(code), now],
  );
  const invite = rows[0];
  if (!invite) return false;
  await client.query("INSERT INTO invite_uses (invite_id, player_id) VALUES ($1, $2)", [invite.id, playerId]);
  return true;
}
