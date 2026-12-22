import { type ForgedFighter, forgedFighterSchema, type TroopSources, withForged } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { ArmyError } from "./errors";

export interface StoredFighter {
  fighter: ForgedFighter;
  retired: boolean;
}

/** Fighters made in the forge, oldest first. A retired one has no source: nobody can get it any more. */
export async function listForged(db: Pool | PoolClient): Promise<StoredFighter[]> {
  const { rows } = await db.query<{ fighter: unknown; retired: boolean }>(
    "SELECT fighter, retired FROM forged_fighters ORDER BY id",
  );
  return rows.flatMap(({ fighter, retired }) => {
    // A fighter saved by an older version of the forge must not stop the game for everybody.
    const parsed = forgedFighterSchema.safeParse(fighter);
    if (!parsed.success) return [];
    const { source, ...rest } = parsed.data;
    return [{ fighter: retired || !source ? rest : { ...rest, source }, retired }];
  });
}

/** All fighters, buildings and places of the game with what the forge has added. */
export async function gameSources(db: Pool | PoolClient): Promise<TroopSources> {
  return withForged(
    loadFieldContent(),
    (await listForged(db)).map((f) => f.fighter),
  );
}

export async function saveForged(pool: Pool, adminId: string, fighter: ForgedFighter): Promise<void> {
  const { troops, dwellings } = loadFieldContent();
  const { recipe, base, source } = fighter;
  if (troops[recipe.id]) {
    throw new ArmyError("reserved_id", `Боєць «${recipe.id}» уже є у грі. Дай новому інший ідентифікатор.`);
  }
  if (!troops[base]) throw new ArmyError("unknown_troop", `Немає загону «${base}», щоб узяти його силу.`);
  if (source?.kind === "building" && !dwellings.some((d) => d.id === source.dwelling)) {
    throw new ArmyError("unknown_dwelling", `Немає будівлі «${source.dwelling}».`);
  }
  await pool.query(
    `INSERT INTO forged_fighters (id, fighter, made_by) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET fighter = EXCLUDED.fighter, retired = false, updated_at = now()`,
    [recipe.id, JSON.stringify(fighter), adminId],
  );
}

/** Players may already have such fighters, so one is never erased, only no longer given out. */
export async function retireForged(pool: Pool, id: string): Promise<void> {
  const { rowCount } = await pool.query("UPDATE forged_fighters SET retired = true, updated_at = now() WHERE id = $1", [
    id,
  ]);
  if (rowCount === 0) throw new ArmyError("not_found", "Такого бійця немає.");
}
