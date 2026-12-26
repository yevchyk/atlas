import { z } from "zod";
import { battleFormatIds, doctrineSchema } from "../content/field";
import { type PlayerNation, playerNationSchema } from "../content/models";
import { idSchema, resourceIdSchema } from "../content/schemas";
import { createRng, seedFromString } from "../random/rng";
import type { Sight } from "./sights";

/** «Варта»: who stands guard at the sights of a city. The phone and the server count it the same way. */

const percent = z.number().int().min(0).max(100);
const treasure = z.record(resourceIdSchema, z.number().int().min(0));
const level = z.number().int().min(1).max(9);
const call = z.string().min(3).max(48);

/** content/world/guards.json */
export const guardRulesSchema = z
  .object({
    note: z.string().optional(),
    on: z.boolean(),
    kinds: z.array(idSchema).min(1),
    never: z.array(z.string().min(2)),
    statue: z.array(z.string().min(1)),
    nobody: percent,
    seeded: z.tuple([level, level]).refine(([from, to]) => from <= to, { message: "from must not be more than to" }),
    /** By strength; the last one is the most there can be. */
    worth: z.array(z.number().int().positive()).min(1).max(9),
    format: z.enum(battleFormatIds),
    doctrine: doctrineSchema,
    /** The ready field for a place where a real one cannot be cut. */
    field: idSchema,
    wear: percent,
    keepDays: z.number().int().min(1).max(60),
    hideMinutes: z.number().int().min(0).max(1440),
    newsHours: z.number().int().min(1).max(24),
    /** How far around the player the server tells of changes. */
    seeMetres: z.number().int().min(500).max(20_000),
    perDay: z.number().int().min(1),
    /** Paid to whoever stands where nobody stood. */
    stand: treasure,
    /** The price of strengthening one's own. */
    raise: treasure,
    win: treasure,
    xp: z.object({ stand: z.number().int().min(0), win: z.number().int().min(0) }).strict(),
    /** By the kind of the place: what a guard says to a stranger and to its own. */
    calls: z.record(idSchema, z.object({ foe: z.array(call).min(1), own: z.array(call).min(1) }).strict()),
    names: z.record(playerNationSchema, z.string().min(1)),
    armies: z.record(
      playerNationSchema,
      z.array(z.object({ troop: idSchema, count: z.number().int().positive() }).strict()).min(2),
    ),
  })
  .strict()
  .refine((r) => r.seeded[1] <= r.worth.length, { message: "a seeded guard is stronger than there can be" })
  .refine((r) => playerNationSchema.options.every((n) => r.armies[n] && r.names[n]), {
    message: "a nation is missing",
  })
  .refine((r) => r.kinds.every((k) => r.calls[k]), { message: "a kind of places has nothing to say" });
export type GuardRules = z.infer<typeof guardRulesSchema>;

export interface Guard {
  nation: PlayerNation;
  strength: number;
}

/** What players have made of a place: who stands there since `at`, null for nobody, and what was seen before. */
export interface GuardChange {
  now: Guard | null;
  before: Guard | null;
  at: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Weeks begin on Monday, and the first day of 1970 was a Thursday. */
const weekOf = (now: number): number => Math.floor((now / DAY + 3) / 7);

/** Whether neighbours may contend for a place at all: no grief, no temples, no army, no statues of people. */
export function guarded({ name, kind }: Pick<Sight, "name" | "kind">, rules: GuardRules): boolean {
  if (!rules.on || !rules.kinds.includes(kind)) return false;
  const words: readonly string[] =
    name
      .toLowerCase()
      .replace(/[’ʼ`]/g, "'")
      .match(/[\p{L}']+/gu) ?? [];
  const first = words[0] ?? "";
  if (first.length > 3 && rules.statue.some((ending) => first.endsWith(ending))) return false;
  // A long word of the list is a beginning; a short one would turn up inside many others.
  return !words.some((word) => rules.never.some((bad) => (bad.length < 5 ? word === bad : word.startsWith(bad))));
}

/** Who stands at a place no player has touched: the same for everybody, and somebody else next week. */
export function seededGuard(id: string, now: number, rules: GuardRules): Guard | null {
  const rng = createRng(seedFromString(`guard:${id}:${weekOf(now)}`));
  if (rng.int(1, 100) <= rules.nobody) return null;
  const nations = playerNationSchema.options;
  const nation = nations[rng.int(0, nations.length - 1)] as PlayerNation;
  return { nation, strength: rng.int(...rules.seeded) };
}

/** What the guard says to somebody of a nation who has come: the same words all day, others tomorrow. */
export function guardCall(
  sight: Pick<Sight, "id" | "kind">,
  guard: Guard,
  to: PlayerNation,
  now: number,
  rules: GuardRules,
): string | null {
  const said = rules.calls[sight.kind]?.[guard.nation === to ? "own" : "foe"];
  if (!said) return null;
  const rng = createRng(seedFromString(`call:${sight.id}:${Math.floor(now / DAY)}`));
  return said[rng.int(0, said.length - 1)] ?? null;
}

const holds = (change: GuardChange, now: number, rules: GuardRules) => now < change.at + rules.keepDays * DAY;

/** Who really stands there now: for whoever has come to the place. */
export const guardAt = (id: string, change: GuardChange | null, now: number, rules: GuardRules): Guard | null =>
  change && holds(change, now, rules) ? change.now : seededGuard(id, now, rules);

/** When the city hears of a change: with its next news. The minute itself would tell where somebody was then. */
export function toldAt(at: number, { hideMinutes, newsHours }: GuardRules): number {
  const between = newsHours * HOUR;
  return Math.ceil((at + hideMinutes * 60_000) / between) * between;
}

/** Who is seen there from afar. */
export const guardSeen = (id: string, change: GuardChange | null, now: number, rules: GuardRules): Guard | null =>
  change && now < toldAt(change.at, rules) ? change.before : guardAt(id, change, now, rules);

export const sameGuard = (a: Guard | null, b: Guard | null): boolean =>
  a?.nation === b?.nation && a?.strength === b?.strength;
