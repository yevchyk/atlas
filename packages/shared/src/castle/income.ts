import type { Building, ResourceId } from "../content/schemas";
import { type Amounts, accrue } from "../economy/outposts";
import { type BuildingLevels, type Construction, settleConstruction } from "./buildings";

const HOUR = 3_600_000;

/** Resources per day the castle's buildings bring in at these levels. */
export function castleIncome(all: readonly Building[], levels: BuildingLevels): Amounts {
  const income: Amounts = {};
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    const data = level > 0 ? building.levels[level - 1] : undefined;
    for (const [resource, perDay] of Object.entries(data?.income ?? {}) as Array<[ResourceId, number]>) {
      income[resource] = (income[resource] ?? 0) + perDay;
    }
  }
  return income;
}

/** The castle's storage cap: the base, raised by any building whose level sets a bigger cap. */
export function castleStorage(all: readonly Building[], levels: BuildingLevels, base: Amounts): Amounts {
  const caps: Amounts = { ...base };
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    const data = level > 0 ? building.levels[level - 1] : undefined;
    for (const [resource, cap] of Object.entries(data?.storage ?? {}) as Array<[ResourceId, number]>) {
      caps[resource] = Math.max(caps[resource] ?? 0, cap);
    }
  }
  return caps;
}

/** Extra wounded creatures per hour per card the castle's buildings heal at these levels. */
export function castleHealing(all: readonly Building[], levels: BuildingLevels): number {
  let perHour = 0;
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    if (level > 0) perHour += building.levels[level - 1]?.healing ?? 0;
  }
  return perHour;
}

/** Cards per week of each creature the castle's dwellings make available at these levels. */
export function castleRecruitRates(all: readonly Building[], levels: BuildingLevels): Counts {
  const rates: Counts = {};
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    const perWeek = level > 0 ? (building.levels[level - 1]?.recruits ?? 0) : 0;
    if (perWeek <= 0) continue;
    for (const creature of building.unlocks) rates[creature] = (rates[creature] ?? 0) + perWeek;
  }
  return rates;
}

/** Amounts keyed by any id (creatures here); fractions grow continuously like resources. */
export type Counts = Record<string, number>;

function accrueCounts(stored: Counts, perHourRates: Counts, hours: number, caps: Counts): Counts {
  const next = { ...stored };
  if (hours <= 0) return next;
  for (const [id, rate] of Object.entries(perHourRates)) {
    if (rate <= 0) continue;
    next[id] = Math.min(caps[id] ?? 0, (next[id] ?? 0) + rate * hours);
  }
  return next;
}

const scale = (rates: Counts, factor: number): Counts =>
  Object.fromEntries(Object.entries(rates).map(([id, value]) => [id, value * factor]));

const perHour = (perDay: Amounts): Amounts =>
  Object.fromEntries(Object.entries(perDay).map(([resource, amount]) => [resource, (amount ?? 0) / 24])) as Amounts;

export interface CastleTimeline {
  levels: BuildingLevels;
  running: Construction[];
  finished: Construction[];
  stored: Amounts;
  /** Per day, at the current levels. */
  income: Amounts;
  caps: Amounts;
  /** When the storage is full at the current levels, or null if nothing is coming in. */
  fullAt: number | null;
  /** Cards waiting to be recruited, per creature (fractions keep growing). */
  recruits: Counts;
  /** Per week, at the current levels. */
  recruitRates: Counts;
  recruitCaps: Counts;
}

export interface RecruitGrowth {
  /** Unrecruited cards pile up for at most this many weeks of growth. */
  capWeeks: number;
  /** A newly built dwelling has its first week's cards ready at once. */
  firstWeekAtOnce: boolean;
}

/**
 * Lazy time for the whole castle: replays income and recruit growth from `accruedAt` to `now`,
 * switching to the new rates and caps the moment each construction finishes, so a town hall finished
 * at 3 a.m. pays more from 3 a.m.
 */
export function runCastle(input: {
  all: readonly Building[];
  levels: BuildingLevels;
  queue: readonly Construction[];
  stored: Amounts;
  recruits?: Counts;
  accruedAt: number;
  now: number;
  baseStorage: Amounts;
  growth?: RecruitGrowth;
}): CastleTimeline {
  const { all, baseStorage, now } = input;
  const growth = input.growth ?? { capWeeks: 1, firstWeekAtOnce: false };
  const settled = settleConstruction(input.levels, input.queue, now);
  let levels: BuildingLevels = { ...input.levels };
  let stored: Amounts = { ...input.stored };
  let recruits: Counts = { ...(input.recruits ?? {}) };
  let from = input.accruedAt;
  const advance = (to: number) => {
    if (to <= from) return;
    const hours = (to - from) / HOUR;
    stored = accrue(stored, perHour(castleIncome(all, levels)), hours, castleStorage(all, levels, baseStorage));
    const rates = castleRecruitRates(all, levels);
    recruits = accrueCounts(recruits, scale(rates, 1 / (7 * 24)), hours, scale(rates, growth.capWeeks));
    from = to;
  };
  // settleConstruction returns finished jobs in finishing order.
  for (const job of settled.finished) {
    advance(job.finishesAt);
    const before = castleRecruitRates(all, levels);
    levels = { ...levels, [job.building]: Math.max(levels[job.building] ?? 0, job.level) };
    if (growth.firstWeekAtOnce && job.level === 1) {
      const after = castleRecruitRates(all, levels);
      for (const [creature, perWeek] of Object.entries(after)) {
        const added = perWeek - (before[creature] ?? 0);
        if (added > 0) recruits[creature] = Math.min(perWeek * growth.capWeeks, (recruits[creature] ?? 0) + added);
      }
    }
  }
  advance(now);
  const income = castleIncome(all, levels);
  const caps = castleStorage(all, levels, baseStorage);
  const recruitRates = castleRecruitRates(all, levels);
  return {
    levels,
    running: settled.running,
    finished: settled.finished,
    stored,
    income,
    caps,
    fullAt: fullAt(stored, income, caps, now),
    recruits,
    recruitRates,
    recruitCaps: scale(recruitRates, growth.capWeeks),
  };
}

function fullAt(stored: Amounts, income: Amounts, caps: Amounts, now: number): number | null {
  let latest = -1;
  for (const [resource, perDay] of Object.entries(income) as Array<[ResourceId, number]>) {
    if (perDay <= 0) continue;
    const missing = Math.max(0, (caps[resource] ?? 0) - (stored[resource] ?? 0));
    latest = Math.max(latest, (missing / perDay) * 24 * HOUR);
  }
  return latest < 0 ? null : now + latest;
}
