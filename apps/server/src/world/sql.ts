import type { TagMatch } from "@atlas/shared";

/**
 * Degrees of longitude/latitude that surely cover `meters` around latitude `lat`.
 * Used as a cheap bounding-box prefilter (`geom && ST_Expand(...)`) so the GiST index on
 * geometry is used before the exact geography distance check.
 */
export function expandDegrees(lat: number, meters: number): number {
  const cos = Math.max(0.01, Math.cos((Math.abs(lat) * Math.PI) / 180));
  return ((meters + 50) / 111_000 / cos) * 1.1;
}

/** Flattens tag matches into parallel key/value arrays for unnest() in SQL. */
export function matchArrays(matches: TagMatch[]): { keys: string[]; values: string[] } {
  const keys: string[] = [];
  const values: string[] = [];
  for (const match of matches) {
    for (const value of match.values) {
      keys.push(match.key);
      values.push(value);
    }
  }
  return { keys, values };
}

/** SQL condition: feature `f` has tag r.key=r.value, where r.value '*' means any value. */
export const tagMatchSql = "((r.value = '*' AND f.tags ? r.key) OR f.tags ->> r.key = r.value)";
