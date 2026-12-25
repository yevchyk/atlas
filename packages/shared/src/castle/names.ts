import { z } from "zod";
import { seedFromString } from "../random/rng";

const word = z
  .string()
  .min(2)
  .max(14)
  .regex(/^[^\s]+$/);

/** content/castle/names.json: the words castles are named with. */
export const castleNamesSchema = z
  .object({
    note: z.string().optional(),
    /** Three forms: for a second word of he, she and it. */
    first: z.array(z.tuple([word, word, word])).min(3),
    second: z.array(z.object({ word, is: z.enum(["he", "she", "it"]) }).strict()).min(3),
  })
  .strict();
export type CastleNames = z.infer<typeof castleNamesSchema>;

const forms = { he: 0, she: 1, it: 2 } as const;

/** Two words by their places in the lists; the first one agrees with the second. */
export function castleName({ first, second }: CastleNames, a: number, b: number): string {
  const [one, two] = [first[a % first.length], second[b % second.length]];
  return one && two ? `${one[forms[two.is]]} ${two.word}` : "";
}

/** Where the words of a name are in the lists; null when it is not made of them. */
export function readCastleName(names: CastleNames, name: string): readonly [number, number] | null {
  const [one, two, more] = name.split(" ");
  const b = names.second.findIndex((s) => s.word === two);
  const is = names.second[b]?.is;
  if (!is || more !== undefined) return null;
  const a = names.first.findIndex((f) => f[forms[is]] === one);
  return a < 0 ? null : [a, b];
}

/** The name of a castle nobody has named yet: always the same one. */
export function givenCastleName(names: CastleNames, castle: string): string {
  const seed = seedFromString(castle);
  return castleName(names, seed % names.first.length, Math.floor(seed / names.first.length) % names.second.length);
}
