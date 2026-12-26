import type { Troop } from "@atlas/shared";

/** So much life in one body makes a beast everybody looks at. */
const GREAT = 600;

interface Somebody {
  troop: string;
  hero?: { model: string } | null | undefined;
}

/**
 * Who stands for an enemy in a picture: those the enemy is called after, else the greatest beast there is, else the
 * one who leads, else the last squad.
 */
export function bossOf<S extends Somebody>(
  squads: readonly S[],
  troops: Readonly<Record<string, Pick<Troop, "hp"> & { name?: string }>>,
  called?: string,
): S | undefined {
  const namesake = called && squads.find((s) => troops[s.troop]?.name === called);
  if (namesake) return namesake;
  const size = (s: S) => troops[s.troop]?.hp ?? 0;
  const [greatest] = [...squads].sort((a, b) => size(b) - size(a));
  if (greatest && size(greatest) >= GREAT) return greatest;
  return squads.find((s) => s.hero) ?? squads.at(-1);
}
