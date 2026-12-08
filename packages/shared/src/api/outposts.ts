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
