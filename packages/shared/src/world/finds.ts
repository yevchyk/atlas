import { z } from "zod";
import { idSchema, resourceIdSchema } from "../content/schemas";
import type { WalletChanges } from "../economy/wallet";
import { createRng, seedFromString } from "../random/rng";

const prize = z.record(resourceIdSchema, z.number().int().positive());

/** content/world/finds.json: small old things that lie in chests, by shelves of the walker's diary. */
export const findRulesSchema = z
  .object({
    note: z.string().optional(),
    /** Percent, by level of the chest; higher levels than listed are like the last one. */
    chance: z.array(z.number().int().min(0).max(100)).min(1),
    /** What a thing the player already has turns into. */
    again: prize,
    shelves: z
      .array(
        z
          .object({
            id: idSchema,
            name: z.string().min(1),
            /** Comes once, when the shelf is full. */
            prize,
            finds: z
              .array(
                z
                  .object({
                    id: idSchema,
                    name: z.string().min(1),
                    story: z.string().min(1),
                    /** How often it comes among the others; 1 is a rare thing. */
                    weight: z.number().int().positive(),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine(
    ({ shelves }) => {
      const ids = shelves.flatMap((s) => s.finds.map((f) => f.id));
      return new Set(ids).size === ids.length;
    },
    { message: "find ids must be unique" },
  );
export type FindRules = z.infer<typeof findRulesSchema>;
export type FindShelf = FindRules["shelves"][number];
export type Find = FindShelf["finds"][number];

/** How many of each thing the player has found. */
export type FoundCounts = Record<string, number>;

/** GET /finds */
export interface FindsView {
  found: FoundCounts;
}

/** What a chest had besides the money. */
export interface FindResult {
  id: string;
  /** The first of its kind for this player; otherwise it has turned into money. */
  first: boolean;
  /** Set when this very thing has filled its shelf: what the shelf brought. */
  prize: WalletChanges | null;
}

const findsOf = (rules: FindRules): Find[] => rules.shelves.flatMap((s) => s.finds);

/** The thing in a chest, if there is one. The same chest always holds the same. */
export function findIn(chest: string, level: number, rules: FindRules): Find | null {
  const rng = createRng(seedFromString(`find:${chest}`));
  const chance = rules.chance[Math.min(Math.max(1, level), rules.chance.length) - 1] ?? 0;
  if (rng.int(1, 100) > chance) return null;
  const all = findsOf(rules);
  let left = rng.int(
    1,
    all.reduce((sum, f) => sum + f.weight, 0),
  );
  for (const find of all) {
    left -= find.weight;
    if (left <= 0) return find;
  }
  return null;
}

export const shelfOf = (find: string, rules: FindRules): FindShelf | undefined =>
  rules.shelves.find((s) => s.finds.some((f) => f.id === find));

/** How many different things of a shelf the player has. */
export const onShelf = (shelf: FindShelf, found: FoundCounts): number =>
  shelf.finds.filter((f) => (found[f.id] ?? 0) > 0).length;
