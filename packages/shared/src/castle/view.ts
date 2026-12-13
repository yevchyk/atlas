import type { ResourceId } from "../content/schemas";
import type { Amounts } from "../economy/outposts";
import type { WalletChanges } from "../economy/wallet";
import type { BuildingLevels, BuildingStatus } from "./buildings";

/** The castle screen's data: GET /castle/buildings. */
export interface CastleBuildingsView {
  now: string;
  levels: BuildingLevels;
  buildings: BuildingStatus[];
  income: {
    /** What has come in and waits to be collected (fractions keep growing). */
    stored: Amounts;
    /** Whole units ready to collect. */
    ready: Amounts;
    perDay: Amounts;
    caps: Amounts;
    fullAt: string | null;
  };
  /** Creatures the castle's dwellings offer. */
  recruits: RecruitOffer[];
  /** The castle market: rate 0 means there is no market yet. */
  market: { rate: number; values: Partial<Record<ResourceId, number>> };
  /** After a lost siege: weaker until `debuffUntil`, safe from sieges until `shieldUntil` (issue C9). */
  siege: { debuffUntil: string | null; shieldUntil: string | null };
}

export interface RecruitOffer {
  creature: string;
  name: string;
  rarity: string;
  /** Whole cards ready to recruit now. */
  available: number;
  perWeek: number;
  cap: number;
  cost: WalletChanges;
  /** Player cards: who made it. */
  author?: string;
  /** Season winners: numbered copies left of the limited print run. */
  printLeft?: number;
}
