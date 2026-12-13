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
  /** Levels of the buildings that work (damaged ones left out): what income, recruiting and the market use. */
  working: BuildingLevels;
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
  /** Buildings damaged in a siege: they stand (count for requirements) but do not work (issue C9). */
  damaged?: readonly string[];
  /** After a lost siege, income and recruit growth run at `share` until `until` (issue C9). */
  debuff?: { until: number; share: number } | null;
  /**
   * More cards per week on top of the dwellings', e.g. approved player cards (issue #123), as they were
   * at moment `at`. They may change only at the moments in `extraRateChanges` (a card approved or hidden),
   * so growth before a card existed, or before it was hidden, is replayed with the rates of that time.
   */
  extraRecruitRates?: (working: BuildingLevels, at: number) => Counts;
  extraRateChanges?: readonly number[];
}): CastleTimeline {
  const { all, baseStorage, now } = input;
  const growth = input.growth ?? { capWeeks: 1, firstWeekAtOnce: false };
  const recruitRatesAt = (levels: BuildingLevels, at: number): Counts => {
    const rates = castleRecruitRates(all, levels);
    for (const [creature, perWeek] of Object.entries(input.extraRecruitRates?.(levels, at) ?? {})) {
      if (perWeek > 0) rates[creature] = (rates[creature] ?? 0) + perWeek;
    }
    return rates;
  };
  const damaged = new Set(input.damaged ?? []);
  const working = (levels: BuildingLevels): BuildingLevels =>
    Object.fromEntries(Object.entries(levels).filter(([id]) => !damaged.has(id)));
  const settled = settleConstruction(input.levels, input.queue, now);
  let levels: BuildingLevels = { ...input.levels };
  let stored: Amounts = { ...input.stored };
  let recruits: Counts = { ...(input.recruits ?? {}) };
  let from = input.accruedAt;
  const step = (to: number, share: number) => {
    if (to <= from) return;
    const hours = (to - from) / HOUR;
    const active = working(levels);
    const income = castleIncome(all, active);
    stored = accrue(stored, perHour(scaleAmounts(income, share)), hours, castleStorage(all, active, baseStorage));
    const rates = recruitRatesAt(active, from);
    recruits = accrueCounts(recruits, scale(rates, share / (7 * 24)), hours, scale(rates, growth.capWeeks));
    from = to;
  };
  // The debuff is one more moment where rates change.
  const advanceSimple = (to: number) => {
    const debuff = input.debuff;
    if (debuff && debuff.until > from && debuff.until < to) step(debuff.until, debuff.share);
    step(to, debuff && from < debuff.until ? debuff.share : 1);
  };
  // So are the moments when extra recruit rates change.
  const changes = [...(input.extraRateChanges ?? [])].sort((a, b) => a - b);
  const advance = (to: number) => {
    for (const at of changes) if (at > from && at < to) advanceSimple(at);
    advanceSimple(to);
  };
  // settleConstruction returns finished jobs in finishing order.
  for (const job of settled.finished) {
    advance(job.finishesAt);
    const before = recruitRatesAt(working(levels), job.finishesAt);
    levels = { ...levels, [job.building]: Math.max(levels[job.building] ?? 0, job.level) };
    if (growth.firstWeekAtOnce && job.level === 1) {
      const after = recruitRatesAt(working(levels), job.finishesAt);
      for (const [creature, perWeek] of Object.entries(after)) {
        const added = perWeek - (before[creature] ?? 0);
        if (added > 0) recruits[creature] = Math.min(perWeek * growth.capWeeks, (recruits[creature] ?? 0) + added);
      }
    }
  }
  advance(now);
  const active = working(levels);
  const debuffed = input.debuff && now < input.debuff.until ? input.debuff.share : 1;
  const income = scaleAmounts(castleIncome(all, active), debuffed);
  const caps = castleStorage(all, active, baseStorage);
  const recruitRates = recruitRatesAt(active, now);
  return {
    levels,
    working: active,
    running: settled.running,
    finished: settled.finished,
    stored,
    income,
    caps,
    fullAt: fullAt(stored, income, caps, now),
    recruits,
    recruitRates: scale(recruitRates, debuffed),
    recruitCaps: scale(recruitRates, growth.capWeeks),
  };
}

const scaleAmounts = (amounts: Amounts, share: number): Amounts =>
  share === 1
    ? amounts
    : (Object.fromEntries(Object.entries(amounts).map(([id, value]) => [id, (value ?? 0) * share])) as Amounts);

function fullAt(stored: Amounts, income: Amounts, caps: Amounts, now: number): number | null {
  let latest = -1;
  for (const [resource, perDay] of Object.entries(income) as Array<[ResourceId, number]>) {
    if (perDay <= 0) continue;
    const missing = Math.max(0, (caps[resource] ?? 0) - (stored[resource] ?? 0));
    latest = Math.max(latest, (missing / perDay) * 24 * HOUR);
  }
  return latest < 0 ? null : now + latest;
}
