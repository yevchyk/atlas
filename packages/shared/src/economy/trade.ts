import { z } from "zod";
import { resourceIdSchema } from "../content/schemas";
import type { WalletChanges } from "./wallet";

const sideSchema = z.record(resourceIdSchema, z.number().int().positive().max(1_000_000_000));

export const tradeOfferSchema = z
  .object({
    /** The other player's id. */
    to: z.string().uuid(),
    give: sideSchema,
    want: sideSchema,
  })
  .refine((o) => Object.keys(o.give).length + Object.keys(o.want).length > 0, "a trade needs something in it")
  .refine(
    (o) => Object.keys(o.give).every((resource) => !(resource in o.want)),
    "the same resource cannot be on both sides",
  );
export type TradeOffer = z.infer<typeof tradeOfferSchema>;

export type TradeStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

export interface TradeView {
  id: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  give: WalletChanges;
  want: WalletChanges;
  status: TradeStatus;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
}

/** The wallet changes accepting a trade makes, for the offering player and the accepting one. */
export function tradeLegs(
  give: WalletChanges,
  want: WalletChanges,
): { offerer: WalletChanges; accepter: WalletChanges } {
  const offerer: WalletChanges = {};
  const accepter: WalletChanges = {};
  for (const [resource, amount] of Object.entries(give) as Array<[keyof WalletChanges, number]>) {
    offerer[resource] = (offerer[resource] ?? 0) - amount;
    accepter[resource] = (accepter[resource] ?? 0) + amount;
  }
  for (const [resource, amount] of Object.entries(want) as Array<[keyof WalletChanges, number]>) {
    offerer[resource] = (offerer[resource] ?? 0) + amount;
    accepter[resource] = (accepter[resource] ?? 0) - amount;
  }
  return { offerer, accepter };
}
