import { z } from "zod";
import { type ResourceId, resourceIdSchema, resourceIds } from "../content/schemas";

/** Balances of every resource; missing resources are 0. */
export type Balances = Record<ResourceId, number>;

/** A change to a wallet: positive credits, negative debits. Integers only. */
export const walletChangesSchema = z
  .record(resourceIdSchema, z.number().int().safe())
  .refine((changes) => Object.values(changes).some((delta) => delta !== 0), "at least one non-zero change");
export type WalletChanges = Partial<Record<ResourceId, number>>;

/** Why a wallet changed. Kept as codes so the journal can be filtered and translated. */
export const walletReasons = [
  "dev_grant",
  "outpost_collect",
  "trade",
  "chest",
  "handful",
  "battle_loot",
  "building",
  "castle_income",
  "healing",
  "market",
  "siege",
  "plunder",
  "repair",
  "recruit",
  "craft",
  "step",
  "night",
  "lesson",
  "find",
  "level",
  "guard",
] as const;
export const walletReasonSchema = z.enum(walletReasons);
export type WalletReason = z.infer<typeof walletReasonSchema>;

export function emptyBalances(): Balances {
  return Object.fromEntries(resourceIds.map((id) => [id, 0])) as Balances;
}

export interface LedgerEntry {
  id: number;
  operationId: string;
  resource: ResourceId;
  delta: number;
  balanceAfter: number;
  reason: WalletReason;
  ref: string | null;
  createdAt: string;
}

/** Returned by the API as 409 when a change would take a balance below zero. */
export interface InsufficientResources {
  error: "insufficient_resources";
  message: string;
  /** How much of each resource is missing. */
  missing: WalletChanges;
}
