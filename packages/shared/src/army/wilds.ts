import type { Campaign } from "../content/campaign";
import type { TroopWilds } from "../content/dwellings";
import type { Terrain } from "../content/schemas";
import type { CellId } from "../geo/cells";
import { createRng, pickWeighted, seedFromString } from "../random/rng";

/** Fighters who wait on the map for a player to come by. */
export interface WildBand {
  cell: CellId;
  troop: string;
  count: number;
  /** Milliseconds: when they move on. */
  until: number;
}

/**
 * Who is in a cell now. Nothing is stored: the same cell gives everybody the same answer until the period
 * ends, and then somebody else comes.
 */
export function wildBandAt(
  cell: CellId,
  terrain: Terrain,
  now: number,
  wilds: TroopWilds,
  rules: Campaign["wild"],
): WildBand | null {
  const period = rules.periodHours * 3_600_000;
  const turn = Math.floor(now / period);
  const rng = createRng(seedFromString(`wild:${cell}:${turn}`));
  if (rng.int(1, 100) > rules.chance) return null;
  const list = wilds.byTerrain[terrain] ?? [];
  if (list.length === 0) return null;
  const who = list[
    pickWeighted(
      rng,
      list.map((w) => w.weight),
    )
  ] as (typeof list)[number];
  return { cell, troop: who.troop, count: rng.int(who.joins[0], who.joins[1]), until: (turn + 1) * period };
}
