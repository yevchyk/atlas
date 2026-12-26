import type { FortPiece } from "../content/fort";

/** What stands of the walls an owner has put up, as far as the yard shows it: how much, never where. */
export interface WallsView {
  /** Fences that stand, percent: 100 closes the ring. */
  ring: number;
  /** Fences broken in a siege and not mended yet, percent of the same ring. */
  broken: number;
  gate: boolean;
  towers: number;
}

/**
 * The yard draws a ring where the owner has drawn a plan of their own. As many fences as the first town hall
 * allows (`round`) close it, so a castle that grows never opens again.
 */
export function wallsOf(pieces: readonly FortPiece[], round: number): WallsView {
  const count = (kinds: ReadonlyArray<FortPiece["kind"]>, broken = false) =>
    pieces.filter((p) => kinds.includes(p.kind) && Boolean(p.broken) === broken).length;
  const share = (n: number) => Math.min(100, Math.round((100 * n) / Math.max(1, round)));
  const ring = share(count(["fence"]));
  return {
    ring,
    broken: Math.min(100 - ring, share(count(["fence"], true))),
    gate: count(["gate"]) > 0,
    towers: count(["archer-tower", "cannon"]),
  };
}

export const sameWalls = (a: WallsView, b: WallsView): boolean =>
  a.ring === b.ring && a.broken === b.broken && a.gate === b.gate && a.towers === b.towers;
