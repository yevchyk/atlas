import type { Amounts } from "../economy/outposts";

/** An outpost as its owner sees it, with storage computed for "now". */
export interface OutpostView {
  id: string;
  cell: string;
  lat: number;
  lng: number;
  createdAt: string;
  /** Whole units ready to collect. */
  ready: Amounts;
  /** Exact storage including fractions. */
  stored: Amounts;
  /** Current hourly production. */
  rates: Amounts;
  caps: Amounts;
  /** When every producing resource will be at its cap at the current rates; null if nothing is produced. */
  fullAt: string | null;
  /** Objects it collects from right now. */
  objects: Array<{ id: string; kind: string; level: number; lat: number; lng: number; distance: number }>;
}

export interface CollectResult {
  collected: Amounts;
  outpost: OutpostView;
}

/** GET /outposts/site: what an outpost would bring where the player stands. */
export interface OutpostSite {
  cell: string;
  /** Hourly production of what stands around; empty when there is nothing to collect. */
  rates: Amounts;
  objects: OutpostView["objects"];
  /** Null when this one is free. */
  cost: Amounts | null;
  count: number;
  limit: number;
  radiusMeters: number;
  /** Why it cannot stand here, in words; null when it can. */
  problem: string | null;
}
