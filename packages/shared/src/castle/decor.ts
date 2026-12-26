import { z } from "zod";
import { idSchema } from "../content/schemas";
import type { Guest } from "./visits";

const times = z.number().int().positive();
const dayOfYear = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "month-day");

/** What a thing of the common is given for: one of these. */
export const deedSchema = z.union([
  /** Comes with the castle itself. */
  z.object({ home: z.literal(true) }).strict(),
  /** Battles won over a kind of beasts. */
  z.object({ beast: idSchema, won: times }).strict(),
  /** Nights the walls have held, all together. */
  z.object({ nights: times }).strict(),
  /** Castles of others taken. */
  z.object({ sieges: times }).strict(),
  /** Stamps of the city's sights. They live on the player's device: the server is told only how many there are. */
  z.object({ stamps: times }).strict(),
  /** Different players who have been here: with a present or for a friendly battle. */
  z.object({ guests: times }).strict(),
  /** A full shelf of old things, content/world/finds.json. */
  z.object({ shelf: idSchema }).strict(),
  /** Some days of the year, the first and the last one. The new year may lie between them. */
  z.object({ from: dayOfYear, to: dayOfYear }).strict(),
]);
export type Deed = z.infer<typeof deedSchema>;

/** content/castle/decor.json: things that remember what the owner of a castle has done. */
export const decorRulesSchema = z
  .object({
    note: z.string().optional(),
    /** How many of them have room on the common. */
    places: z.number().int().min(1).max(12),
    things: z
      .array(
        z
          .object({
            id: idSchema,
            name: z.string().min(1),
            /** A word or two under a thing that is not earned yet. */
            hint: z.string().min(1).max(18),
            how: z.string().min(1),
            memory: z.string().min(1),
            /** What is said when it is touched in the town. */
            says: z.array(z.string().min(1)).min(1),
            for: deedSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine(({ things }) => new Set(things.map((t) => t.id)).size === things.length, "thing ids must be unique");
export type DecorRules = z.infer<typeof decorRulesSchema>;
export type DecorThing = DecorRules["things"][number];

/** So much of what is asked has been done. */
export interface Progress {
  have: number;
  of: number;
}

/** What the player has done so far, as far as the common asks. */
export interface Merits {
  /** Battles won over each kind of beasts. */
  beasts: Readonly<Record<string, number>>;
  nights: number;
  sieges: number;
  stamps: number;
  guests: number;
  /** Things found, by shelf. */
  shelves: Readonly<Record<string, Progress>>;
}

/** Whether `today` (month-day) lies in the days from `from` to `to`, both included. */
const within = (today: string, from: string, to: string): boolean =>
  from <= to ? today >= from && today <= to : today >= from || today <= to;

export function progressOf(deed: Deed, deeds: Merits, today: string): Progress {
  const upTo = (have: number, of: number): Progress => ({ have: Math.min(have, of), of });
  if ("beast" in deed) return upTo(deeds.beasts[deed.beast] ?? 0, deed.won);
  if ("nights" in deed) return upTo(deeds.nights, deed.nights);
  if ("sieges" in deed) return upTo(deeds.sieges, deed.sieges);
  if ("stamps" in deed) return upTo(deeds.stamps, deed.stamps);
  if ("guests" in deed) return upTo(deeds.guests, deed.guests);
  if ("shelf" in deed) return deeds.shelves[deed.shelf] ?? { have: 0, of: 1 };
  if ("from" in deed) return { have: within(today, deed.from, deed.to) ? 1 : 0, of: 1 };
  return { have: 1, of: 1 };
}

export const isEarned = ({ have, of }: Progress): boolean => have >= of;

/** What stands where; `null` is an empty place. */
export type Common = ReadonlyArray<string | null>;

/** GET /castle/decor */
export interface DecorView {
  places: Common;
  /** By thing: how far the player is from it. */
  things: Record<string, Progress>;
  /** Whose presents stand on the table, the latest first. */
  guests?: Guest[];
}

/** The common as it is seen: a thing of a season stands there only in its days. */
export function commonOf(rules: DecorRules, stored: Common, deeds: Merits, today: string): DecorView {
  const things = Object.fromEntries(rules.things.map((t) => [t.id, progressOf(t.for, deeds, today)]));
  const stands = (id: string | null | undefined) => (id && things[id] && isEarned(things[id]) ? id : null);
  return { places: Array.from({ length: rules.places }, (_, i) => stands(stored[i])), things };
}

/**
 * Puts a thing on a place; no place takes it away. It leaves the place it had, and whatever stood on the new one
 * goes back to the shelf.
 */
export function arrange(common: Common, places: number, thing: string, place: number | null): Array<string | null> {
  return Array.from({ length: places }, (_, i) => {
    if (i === place) return thing;
    const old = common[i] ?? null;
    return old === thing ? null : old;
  });
}
