import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CastleNames, castleNamesSchema, givenCastleName, readCastleName } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { CastleError } from "./errors";

const file = fileURLToPath(new URL("../../../../content/castle/names.json", import.meta.url));
let cached: CastleNames | undefined;
export function loadCastleNames(): CastleNames {
  cached ??= castleNamesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

/** What a castle is called: the way its owner wants, or the way it came to be called. */
export const nameOf = (castle: { id: string; name: string | null }): string =>
  castle.name ?? givenCastleName(loadCastleNames(), castle.id);

export async function nameCastle(pool: Pool, playerId: string, name: string): Promise<void> {
  if (!readCastleName(loadCastleNames(), name)) throw new CastleError("no_name", "Такої назви в списку немає.");
  const { rowCount } = await pool.query("UPDATE castles SET name = $2 WHERE owner_id = $1", [playerId, name]);
  if (!rowCount) throw new CastleError("no_castle", "Спершу заклади замок.");
}
