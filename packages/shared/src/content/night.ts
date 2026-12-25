import { z } from "zod";
import { enemyOfWorth } from "../army/army";
import { battleFormatIds, type Troop } from "./field";
import { idSchema, type ResourceId, resourceIdSchema } from "./schemas";

const percent = z.number().int().min(0).max(100);
const amounts = z.record(resourceIdSchema, z.number().int().min(0));
const hour = z.number().int().min(0).max(23);

/** content/battle/night.json: who comes to the castles at night, and what it brings to have held. */
export const nightRulesSchema = z
  .object({
    note: z.string().optional(),
    /** Off: no horde ever comes, and the game says nothing about nights. */
    enabled: z.boolean(),
    timeZone: z.string().min(1),
    /** The hour the horde comes, and the hour the owner hears of it. */
    strikesAt: hour,
    tellsAt: hour,
    /** Castles of players who were not seen for so many days are left alone. */
    awakeDays: z.number().int().min(1),
    format: z.enum(battleFormatIds),
    /** So many nights the watch plays ahead to say how the next one may go. */
    rehearsals: z.number().int().min(1).max(9),
    /** Strength of the horde: on the first night, for every night held in a row, and never more than `most`. */
    worth: z.object({ first: z.number().int(), step: z.number().int().min(0), most: z.number().int() }).strict(),
    /** After a defeat so much of the row of nights is kept: the next horde is weaker, but not a beginner's one. */
    keepShare: percent,
    loot: amounts,
    lootStep: amounts,
    /** No resource of the loot grows over this. */
    lootMost: z.number().int().min(0),
    /** After every so many nights in a row a part of the largest beaten crowd stays with the castle. */
    joins: z.object({ every: z.number().int().min(1), share: percent }).strict(),
    /** They come one after another, night by night, to everybody the same. */
    hordes: z
      .array(
        z
          .object({
            id: idSchema,
            name: z.string().min(1),
            /** How they come, in a few words. */
            way: z.string().min(1).max(32),
            about: z.string().min(1),
            advice: z.string().min(1),
            doctrine: z.enum(["aggressive", "defensive", "focus-strongest", "protect-temporary"]),
            troops: z.array(idSchema).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type NightRules = z.infer<typeof nightRulesSchema>;
export type Horde = NightRules["hordes"][number];

const DAY = 24 * 60 * 60 * 1000;

/** How far the clock on the wall is ahead of UTC, in milliseconds. */
function ahead(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const of = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"), of("second"));
  return wall - Math.floor(at / 1000) * 1000;
}

/** A night by the date of its morning. */
export interface Night {
  /** 2026-12-25 */
  date: string;
  strikesAt: number;
  tellsAt: number;
}

/** The night with this number of days since 1970. */
function nightOn(day: number, rules: NightRules): Night {
  const at = (h: number) => {
    const wall = day * DAY + h * 60 * 60 * 1000;
    return wall - ahead(wall - ahead(wall, rules.timeZone), rules.timeZone);
  };
  return {
    date: new Date(day * DAY).toISOString().slice(0, 10),
    strikesAt: at(rules.strikesAt),
    tellsAt: at(rules.tellsAt),
  };
}

const dayOf = (night: Pick<Night, "date">): number => Math.round(Date.parse(`${night.date}T00:00:00Z`) / DAY);

/** The latest night the horde has already come. */
export function lastNight(now: number, rules: NightRules): Night {
  const today = nightOn(Math.floor((now + ahead(now, rules.timeZone)) / DAY), rules);
  return today.strikesAt <= now ? today : nightOn(dayOf(today) - 1, rules);
}

/** The night so many nights after this one. */
export const nightsLater = (night: Pick<Night, "date">, nights: number, rules: NightRules): Night =>
  nightOn(dayOf(night) + nights, rules);

export const nextNight = (now: number, rules: NightRules): Night => nightsLater(lastNight(now, rules), 1, rules);

export const hordeOf = (night: Pick<Night, "date">, rules: NightRules): Horde =>
  rules.hordes[dayOf(night) % rules.hordes.length] as Horde;

/** What is remembered of a night: nights held in a row, this one included, and how strong the next horde is. */
export interface NightRow {
  /** 0 after a defeat. */
  held: number;
  /** Steps of strength of the horde that came. */
  wave: number;
}

/** Steps of strength of the next horde. */
export function nextWave(last: NightRow | null, rules: NightRules): number {
  if (!last) return 0;
  return last.held > 0 ? last.wave + 1 : Math.floor((last.wave * rules.keepShare) / 100);
}

export const waveWorth = (wave: number, rules: NightRules): number =>
  Math.min(rules.worth.most, rules.worth.first + rules.worth.step * wave);

/** The horde of a night as one side of a battle: who comes, how many of them, and how they fight. */
export function crowdOf(night: Pick<Night, "date">, wave: number, rules: NightRules, troops: Record<string, Troop>) {
  const { name, doctrine, troops: kinds } = hordeOf(night, rules);
  const squads = kinds.map((troop) => ({ troop }));
  return { name, doctrine, squads: enemyOfWorth(squads, troops, waveWorth(wave, rules)) };
}

/** What a held night brings. */
export function nightLoot(wave: number, rules: NightRules): Partial<Record<ResourceId, number>> {
  const all: Partial<Record<ResourceId, number>> = {};
  for (const from of [rules.loot, rules.lootStep]) {
    for (const [r, n] of Object.entries(from) as Array<[ResourceId, number]>) {
      all[r] = (all[r] ?? 0) + (from === rules.loot ? n : n * wave);
    }
  }
  return Object.fromEntries(
    Object.entries(all)
      .map(([r, n]) => [r, Math.min(rules.lootMost, n)] as const)
      .filter(([, n]) => n > 0),
  );
}

/** Who of the beaten horde stays with the castle after `held` nights in a row; nobody on most nights. */
export function whoStays(
  squads: ReadonlyArray<{ troop: string; count?: number | undefined }>,
  held: number,
  troops: Record<string, Troop>,
  rules: NightRules,
): Record<string, number> {
  if (held === 0 || held % rules.joins.every !== 0) return {};
  const heads = (s: (typeof squads)[number]) => s.count ?? troops[s.troop]?.count ?? 0;
  const most = [...squads].sort((a, b) => heads(b) - heads(a))[0];
  const count = most ? Math.floor((heads(most) * rules.joins.share) / 100) : 0;
  return most && count > 0 ? { [most.troop]: count } : {};
}
